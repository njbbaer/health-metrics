from flask import Flask, render_template

app = Flask(__name__)


@app.get("/")
@app.get("/<path:_path>")
def app_page(_path: str = "") -> str:
    return render_template("index.html")
