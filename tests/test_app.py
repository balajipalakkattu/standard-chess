import unittest

from app import app, games, games_lock, socketio


class ChessGameTests(unittest.TestCase):
    def setUp(self):
        app.config["TESTING"] = True
        with games_lock:
            games.clear()
        self.first = socketio.test_client(app)

    def tearDown(self):
        self.first.disconnect()
        with games_lock:
            games.clear()

    def event(self, client, name):
        events = [item for item in client.get_received() if item["name"] == name]
        return events[-1]["args"][0]

    def create_remote_game(self):
        self.first.emit("create_game", {"mode": "remote", "name": "White"})
        return self.event(self.first, "joined")["room"]

    def test_remote_players_share_legal_moves_and_turns(self):
        room = self.create_remote_game()
        second = socketio.test_client(app)
        second.emit("join_game", {"room": room, "name": "Black"})
        self.event(second, "joined")

        self.first.emit("make_move", {"room": room, "move": "e2e4"})
        state = self.event(self.first, "game_state")
        self.assertEqual(state["turn"], "black")
        self.assertIn("e7e5", state["legal_moves"])
        self.assertEqual(self.event(second, "game_state")["fen"], state["fen"])

        self.first.emit("make_move", {"room": room, "move": "e7e5"})
        self.assertEqual(self.event(self.first, "game_error")["message"], "It is not your turn.")
        second.emit("make_move", {"room": room, "move": "e7e5"})
        state = self.event(second, "game_state")
        self.assertEqual(state["turn"], "white")
        second.disconnect()

    def test_remote_game_rejects_illegal_move(self):
        room = self.create_remote_game()
        second = socketio.test_client(app)
        second.emit("join_game", {"room": room, "name": "Black"})
        self.event(second, "joined")
        state = self.event(self.first, "game_state")
        self.assertEqual(state["turn"], "white")
        self.first.emit("make_move", {"room": room, "move": "e2e5"})
        self.assertEqual(self.event(self.first, "game_error")["message"], "That move is not legal.")
        self.assertEqual(state["fen"].split()[0], "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR")
        second.disconnect()

    def test_local_game_allows_both_sides_from_one_connection(self):
        self.first.emit("create_game", {"mode": "local", "name": "Alex"})
        joined = self.event(self.first, "joined")
        self.first.emit("make_move", {"room": joined["room"], "move": "e2e4"})
        self.first.emit("make_move", {"room": joined["room"], "move": "e7e5"})
        state = self.event(self.first, "game_state")
        self.assertEqual(state["turn"], "white")
        self.assertEqual([player["name"] for player in state["players"]], ["Alex", "Black"])

    def test_invite_rejects_a_third_player(self):
        room = self.create_remote_game()
        second = socketio.test_client(app)
        second.emit("join_game", {"room": room, "name": "Black"})
        self.event(second, "joined")

        third = socketio.test_client(app)
        third.emit("join_game", {"room": room, "name": "Third"})
        self.assertEqual(self.event(third, "game_error")["message"], "This game already has two players.")
        second.disconnect()
        third.disconnect()


if __name__ == "__main__":
    unittest.main()
