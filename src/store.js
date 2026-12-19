const fs = require('fs');
const path = require('path');
const { seed } = require('./seed');

const DATA_DIR = process.env.BOUSSALA_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

let db = null;

function load() {
  if (db) return db;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } else {
    db = seed();
    save();
  }
  return db;
}

function save() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function reset() {
  db = null;
  return load();
}

module.exports = { load, save, reset, DATA_DIR, DB_FILE, UPLOAD_DIR };
