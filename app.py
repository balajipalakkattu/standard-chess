import os
import secrets
import threading
import time

import chess
from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit, join_room


app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", secrets.token_hex(32))
socketio = SocketIO(app, async_mode="threading")

ROOM_TTL_SECONDS = 24 * 60 * 60
games: dict[str, dict] = {}
games_lock = threading.RLock()


@app.get("/")
def index():
    return render_template("index.html")


def _clean_name(value: object) -> str:
    if not isinstance(value, str):
        return "Player"
    name = " ".join(value.split())[:24]
    return name or "Player"


def _prune_expired_games() -> None:
    cutoff = time.time() - ROOM_TTL_SECONDS
    for code in [code for code, game in games.items() if game["updated_at"] < cutoff]:
        del games[code]


def _game_state(code: str, game: dict) -> dict:
    board = game["board"]
    outcome = board.outcome(claim_draw=True)
    if outcome is None:
        status = f"{'White' if board.turn else 'Black'} to move"
    elif outcome.winner is None:
        status = "Draw"
    else:
        status = f"{'White' if outcome.winner else 'Black'} wins"

    return {
        "room": code,
        "mode": game["mode"],
        "fen": board.fen(),
        "turn": "white" if board.turn else "black",
        "legal_moves": [move.uci() for move in board.legal_moves],
        "last_move": game["last_move"],
        "is_check": board.is_check(),
        "game_over": outcome is not None,
        "status": status,
        "players": [
            {
                "name": seat["name"] or "Waiting for player",
                "color": seat["color"],
                "connected": seat["sid"] is not None,
            }
            for seat in game["players"]
        ],
    }


def _publish_state(code: str, game: dict) -> None:
    socketio.emit("game_state", _game_state(code, game), to=code)


def _send_error(message: str) -> None:
    emit("game_error", {"message": message}, to=request.sid)


@socketio.on("create_game")
def create_game(data: object):
    if not isinstance(data, dict):
        _send_error("Please enter your name and try again.")
        return

    mode = data.get("mode")
    if mode not in ("remote", "local"):
        _send_error("Choose local play or an invite game.")
        return

    name = _clean_name(data.get("name"))
    with games_lock:
        _prune_expired_games()
        code = secrets.token_urlsafe(6)
        while code in games:
            code = secrets.token_urlsafe(6)
        players = [
            {"sid": request.sid, "name": name, "color": "white"},
            {
                "sid": request.sid if mode == "local" else None,
                "name": "Black" if mode == "local" else None,
                "color": "black",
            },
        ]
        game = {
            "board": chess.Board(),
            "mode": mode,
            "players": players,
            "last_move": None,
            "updated_at": time.time(),
        }
        games[code] = game
        join_room(code)
        emit("joined", {"room": code, "color": "white", "mode": mode})
        _publish_state(code, game)


@socketio.on("join_game")
def join_game(data: object):
    if not isinstance(data, dict):
        _send_error("Enter a valid invite code.")
        return

    code = data.get("room")
    if not isinstance(code, str) or not code.strip() or len(code) > 32:
        _send_error("Enter a valid invite code.")
        return
    code = code.strip()
    name = _clean_name(data.get("name"))

    with games_lock:
        _prune_expired_games()
        game = games.get(code)
        if game is None or game["mode"] != "remote":
            _send_error("That invite link is invalid or has expired.")
            return

        existing = next(
            (seat for seat in game["players"] if seat["sid"] == request.sid),
            None,
        )
        if existing is None:
            seat = next(
                (player for player in game["players"] if player["sid"] is None),
                None,
            )
            if seat is None:
                _send_error("This game already has two players.")
                return
            seat["sid"] = request.sid
            seat["name"] = name
        else:
            existing["name"] = name
            seat = existing

        game["updated_at"] = time.time()
        join_room(code)
        emit("joined", {"room": code, "color": seat["color"], "mode": game["mode"]})
        _publish_state(code, game)


@socketio.on("make_move")
def make_move(data: object):
    if not isinstance(data, dict):
        _send_error("That move could not be made.")
        return

    code = data.get("room")
    uci = data.get("move")
    if not isinstance(code, str) or not isinstance(uci, str):
        _send_error("That move could not be made.")
        return

    with games_lock:
        game = games.get(code)
        if game is None:
            _send_error("This game has ended or expired.")
            return

        board = game["board"]
        if board.is_game_over(claim_draw=True):
            _send_error("This game is already over.")
            return
        if game["mode"] == "remote" and sum(
            seat["sid"] is not None for seat in game["players"]
        ) < 2:
            _send_error("Waiting for your opponent to join.")
            return

        color = "white" if board.turn else "black"
        is_player_turn = any(
            seat["sid"] == request.sid and seat["color"] == color
            for seat in game["players"]
        )
        if not is_player_turn:
            _send_error("It is not your turn.")
            return

        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            _send_error("That move is not legal.")
            return
        if move not in board.legal_moves:
            _send_error("That move is not legal.")
            return

        san = board.san(move)
        board.push(move)
        game["last_move"] = {"uci": move.uci(), "san": san}
        game["updated_at"] = time.time()
        _publish_state(code, game)


@socketio.on("disconnect")
def disconnect():
    with games_lock:
        for code, game in games.items():
            changed = False
            for seat in game["players"]:
                if seat["sid"] == request.sid:
                    seat["sid"] = None
                    changed = True
            if changed:
                game["updated_at"] = time.time()
                _publish_state(code, game)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    socketio.run(app, host="0.0.0.0", port=port)
