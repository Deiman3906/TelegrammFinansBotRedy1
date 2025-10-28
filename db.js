const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '..', 'data.sqlite'));

// users
db.prepare(`
  CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY,
    first_name TEXT,
    username TEXT,
    is_partner BOOLEAN DEFAULT 0
  )
`).run();

// categories
db.prepare(`
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('income','expense')),
    name TEXT NOT NULL
  )
`).run();

// transactions
db.prepare(`
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('income','expense')),
    category_id INTEGER,
    amount REAL NOT NULL,
    note TEXT,
    is_shared BOOLEAN DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(user_id),
    FOREIGN KEY(category_id) REFERENCES categories(id)
  )
`).run();

// seed default categories if empty
const count = db.prepare(`SELECT COUNT(*) AS c FROM categories`).get().c;
if (count === 0) {
  const seed = db.prepare(`INSERT INTO categories (type, name) VALUES (?, ?)`);
  [
    ['expense','Кафе'],
    ['expense','Развлечения'],
    ['expense','Аренда квартиры'],
    ['expense','Транспорт'],
    ['expense','Продукты'],
    ['expense','Связь'],
    ['expense','Здоровье'],
    ['expense','Прочее'],
    ['expense','Коммунальные'],
    ['expense','Оплата подписки'],
    ['expense','Гигиена'],
    ['expense','Шопинг'],
    ['expense','На двоих'],
    ['expense','Подарки'],
    ['expense','Свидание'],
    ['income','Зарплата'],
    ['income','Подработка'],
    ['income','Переводы']
  ].forEach(([type, name]) => seed.run(type, name));
}

module.exports = db;
