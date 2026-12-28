const fs = require("fs");
const path = require("path");
const { dataPath } = require("./paths");

const dir = () => dataPath("shots");
const VALID_NAME = /^[\w-][\w.-]*\.(png|jpe?g)$/;

function listShots() {
  try {
    return fs.readdirSync(dir()).filter((f) => VALID_NAME.test(f)).sort().reverse();
  } catch {
    return [];
  }
}

function readShot(name) {
  if (!VALID_NAME.test(name)) return null;
  try {
    return {
      body: fs.readFileSync(path.join(dir(), name)),
      type: name.endsWith(".png") ? "image/png" : "image/jpeg",
    };
  } catch {
    return null;
  }
}

module.exports = { listShots, readShot };
