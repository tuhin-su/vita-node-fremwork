const WebSocketHandler = require("../core/WebSocketHandler");
const jwt = require("../core/jwt");

class UserHandler extends WebSocketHandler {
  constructor() {
    super(); // namespace: 'user'
    this.publicCommands = ["login", "register"]; // 👈 No auth needed
  }

  async login() {
    const { username, password } = this.body;
    if (username === "admin" && password === "1234") {
      const token = jwt.sign({ username, role: "admin" });
      this.send({ status: "success", msg: "Logged in", token });
    } else {
      this.send({ status: "error", msg: "Invalid credentials" });
    }
  }

  async register() {
    this.send({ status: "success", msg: "Registration logic placeholder" });
  }

  async profile() {
    this.requireAuth(); // Not needed but optional
    this.send({ status: "success", user: this.user });
  }
}

module.exports = new UserHandler();
