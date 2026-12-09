# Opening Move

A browser-based chess game for two players. Play locally on one device or create a private invite link for a remote opponent. The server validates every move using `python-chess`.

## Run locally

Use Python 3.10 or newer:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

Open [http://localhost:5000](http://localhost:5000). Choose **Play locally** to share one board, or **Create an invite link** and send the link to your opponent. Both players need to be able to access the same deployed server for remote play; `localhost` links work only on your own device.

## Deploy to Render

1. Push this folder to a GitHub repository.
2. In Render, choose **New → Blueprint**, connect the repository, and apply the included `render.yaml`.
3. Wait for the service to deploy, then open its `onrender.com` address and create an invite link.

The Render configuration uses one Gunicorn worker because live games are kept in server memory. Rooms expire after 24 hours of inactivity; a server restart or redeploy ends active games. For persistent games or multiple server instances, move game state to a shared store such as Redis.
