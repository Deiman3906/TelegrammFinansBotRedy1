require('dotenv').config();
const { Telegraf, Markup, session } = require('telegraf');
const db = require('./db');

const botToken = process.env.BOT_TOKEN;
if (!botToken) {
  console.log('Укажи BOT_TOKEN в .env');
  process.exit(1);
}
const bot = new Telegraf(botToken);

// Добавляем middleware для сессий
bot.use(session());

// helpers
const getOrCreateUser = (ctx) => {
  const user = ctx.from;
  db.prepare(`
    INSERT OR IGNORE INTO users (user_id, first_name, username)
    VALUES (@id, @first_name, @username)
  `).run({
    id: user.id,
    first_name: user.first_name || '',
    username: user.username || ''
  } catch (error) {
    console.error('������ ��� ��������� ������:', error);
    ctx.reply('��������� ������. ���������� ��� ���.', mainMenu());
    ctx.session = {};
  }
});
};

const mainMenu = () =>
  Markup.keyboard([
    ['💰 Доход Ваня', '💰 Доход Аня'],
    ['💸 Расход Ваня', '💸 Расход Аня'],
    ['📊 Отчет', '📁 Категории'],
    ['🗑️ Очистить историю']
  ]).resize();

const typeMenu = () =>
  Markup.keyboard([
    ['➕ Доход', '➖ Расход'],
    ['❌ Отмена']
  ]).resize();

const getCategoryButtons = (type) => {
  const categories = db.prepare(`
    SELECT id, name FROM categories 
    WHERE type = ? 
    ORDER BY name
  `).all(type);
  
  const buttons = [];
  for (let i = 0; i < categories.length; i += 2) {
    const row = [categories[i].name];
    if (categories[i + 1]) {
      row.push(categories[i + 1].name);
    }
    buttons.push(row);
  }
  buttons.push(['❌ Отмена']);
  
  return Markup.keyboard(buttons).resize();
};

bot.start((ctx) => {
  getOrCreateUser(ctx);
  ctx.session = {};
  ctx.reply('👥 Привет! Это общий финансовый помощник для Ваня и Аня. Выбери действие:', mainMenu());
});

// Кнопка "На двоих"
bot.hears('👥 На двоих', (ctx) => {
  ctx.session = { step: 'choose_type', isShared: true };
  ctx.reply('Выбери тип операции:', typeMenu());
});

// Кнопка "Доход" (личный)
bot.hears('➕ Доход', (ctx) => {
  if (ctx.session?.step === 'choose_type') {
    // Это выбор типа в процессе "На двоих"
    ctx.session.type = 'income';
    ctx.session.step = 'choose_category';
    ctx.reply('Выбери категорию дохода:', getCategoryButtons('income'));
  } else {
    // Прямое добавление дохода (личный)
    ctx.session = { step: 'choose_income_person', type: 'income', isShared: false };
    ctx.reply('Чей доход?', Markup.keyboard([
      ['💰 Доход Ваня', '💰 Доход Аня'],
      ['❌ Отмена']
    ]).resize());
  }
});

// Кнопка "Расход" (личный)
bot.hears('➖ Расход', (ctx) => {
  if (ctx.session?.step === 'choose_type') {
    // Это выбор типа в процессе "На двоих"
    ctx.session.type = 'expense';
    ctx.session.step = 'choose_category';
    ctx.reply('Выбери категорию расхода:', getCategoryButtons('expense'));
  } else {
    // Прямое добавление расхода (личный)
    ctx.session = { step: 'choose_category', type: 'expense', isShared: false };
    ctx.reply('Выбери категорию расхода:', getCategoryButtons('expense'));
  }
});

// Отмена
bot.hears('❌ Отмена', (ctx) => {
  ctx.session = {};
  ctx.reply('Операция отменена.', mainMenu());
});

bot.hears('📁 Категории', (ctx) => {
  const rows = db.prepare(`SELECT id, type, name FROM categories ORDER BY type, name`).all();
  const text = rows.map(r => `${r.type === 'income' ? 'Доход' : 'Расход'} • ${r.name}`).join('\n') || 'Категорий пока нет';
  ctx.reply(text, mainMenu());
});

bot.hears('📊 Отчет', (ctx) => {
  // Получаем доходы и расходы по людям
  const incomeByPerson = db.prepare(`
    SELECT 
      CASE 
        WHEN note LIKE '%для Ваня%' OR note LIKE '%Ваня%' THEN 'Ваня'
        WHEN note LIKE '%для Аня%' OR note LIKE '%Аня%' THEN 'Аня'
        ELSE 'Неизвестно'
      END as person,
      ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'income' AND date(created_at) = date('now')
    GROUP BY person
  `).all();

  const expenseByPerson = db.prepare(`
    SELECT 
      CASE 
        WHEN note LIKE '%для Ваня%' OR note LIKE '%Ваня%' THEN 'Ваня'
        WHEN note LIKE '%для Аня%' OR note LIKE '%Аня%' THEN 'Аня'
        ELSE 'Неизвестно'
      END as person,
      ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'expense' AND date(created_at) = date('now')
    GROUP BY person
  `).all();

  // Получаем последние 5 транзакций
  const recentTransactions = db.prepare(`
    SELECT t.amount, t.type, t.note, t.created_at, u.first_name, t.is_shared
    FROM transactions t
    LEFT JOIN users u ON u.user_id = t.user_id
    ORDER BY t.created_at DESC
    LIMIT 5
  `).all();

  // Формируем отчет по людям
  const incomeLines = incomeByPerson.map(p => `  💰 ${p.person}: ${p.total}₽`).join('\n');
  const expenseLines = expenseByPerson.map(p => `  💸 ${p.person}: ${p.total}₽`).join('\n');
  
  // Вычисляем общий баланс
  const totalIncome = incomeByPerson.reduce((sum, p) => sum + p.total, 0);
  const totalExpense = expenseByPerson.reduce((sum, p) => sum + p.total, 0);
  const totalBalance = totalIncome - totalExpense;
  const balanceIcon = totalBalance > 0 ? '💚' : totalBalance < 0 ? '❤️' : '⚪';
  const balanceLine = `  ${balanceIcon} Общий баланс: ${totalBalance}₽`;
  
  const recentLines = recentTransactions.map(t => {
    const user = t.first_name || 'Неизвестный';
    const shared = t.is_shared ? '👥' : '👤';
    const type = t.type === 'income' ? '+' : '-';
    const date = new Date(t.created_at).toLocaleDateString('ru-RU');
    
    // Определяем чья это транзакция
    let person = '';
    if (t.note && t.note.includes('Ваня')) person = ' (Ваня)';
    else if (t.note && t.note.includes('Аня')) person = ' (Аня)';
    
    return `${shared} ${user}: ${type}${t.amount}₽${person} ${t.note ? `(${t.note})` : ''} - ${date}`;
  }).join('\n');

  ctx.reply([
    `💰 Отчет на сегодня:`,
    ``,
    `Доходы:`,
    incomeLines || '  Нет доходов',
    ``,
    `Расходы:`,
    expenseLines || '  Нет расходов',
    ``,
    `💳 Баланс:`,
    balanceLine,
    ``,
    `📋 Последние операции:`,
    recentLines || 'Операций пока нет'
  ].join('\n'), mainMenu());
});

bot.hears('⚙️ Настройки', (ctx) => {
  ctx.reply('Скоро добавим настройки валюты и свои категории.', mainMenu());
});

bot.hears('🗑️ Очистить историю', (ctx) => {
  ctx.session = { step: 'confirm_clear' };
  ctx.reply('⚠️ ВНИМАНИЕ! Это удалит ВСЕ транзакции навсегда!\n\nПодтверди действие:', 
    Markup.keyboard([
      ['✅ Да, удалить всё'],
      ['❌ Отмена']
    ]).resize()
  );
});

bot.hears('✅ Да, удалить всё', (ctx) => {
  if (ctx.session?.step === 'confirm_clear') {
    // Удаляем все транзакции
    const result = db.prepare('DELETE FROM transactions').run();
    
    ctx.reply(`🗑️ История очищена! Удалено ${result.changes} записей.`, mainMenu());
    ctx.session = {};
  } else {
    ctx.reply('Операция отменена.', mainMenu());
  }
});

bot.hears('💰 Доход Ваня', (ctx) => {
  if (ctx.session?.step === 'choose_income_person') {
    ctx.session.person = 'Ваня';
    ctx.session.step = 'choose_category';
    ctx.reply('Выбери категорию дохода:', getCategoryButtons('income'));
  } else {
    // Прямое добавление дохода Вани
    ctx.session = { step: 'choose_category', type: 'income', person: 'Ваня', isShared: false };
    ctx.reply('Выбери категорию дохода Вани:', getCategoryButtons('income'));
  }
});

bot.hears('💰 Доход Аня', (ctx) => {
  if (ctx.session?.step === 'choose_income_person') {
    ctx.session.person = 'Аня';
    ctx.session.step = 'choose_category';
    ctx.reply('Выбери категорию дохода:', getCategoryButtons('income'));
  } else {
    // Прямое добавление дохода Ани
    ctx.session = { step: 'choose_category', type: 'income', person: 'Аня', isShared: false };
    ctx.reply('Выбери категорию дохода Ани:', getCategoryButtons('income'));
  }
});

bot.hears('💸 Расход Ваня', (ctx) => {
  ctx.session = { step: 'choose_category', type: 'expense', person: 'Ваня', isShared: false };
  ctx.reply('Выбери категорию расхода Вани:', getCategoryButtons('expense'));
});

bot.hears('💸 Расход Аня', (ctx) => {
  ctx.session = { step: 'choose_category', type: 'expense', person: 'Аня', isShared: false };
  ctx.reply('Выбери категорию расхода Ани:', getCategoryButtons('expense'));
});

// Обработка текстовых сообщений
bot.on('text', (ctx) => {
  try {
  const text = ctx.message.text.trim();
  
  // Отладочная информация
  console.log('Получено сообщение:', text);
  console.log('Текущая сессия:', ctx.session);
  
  // Если пользователь на шаге выбора категории
  if (ctx.session?.step === 'choose_category') {
    const type = ctx.session.type;
    const category = db.prepare(`
      SELECT id, name FROM categories 
      WHERE name = ? AND type = ?
    `).get(text, type);
    
    if (category) {
      ctx.session.categoryId = category.id;
      ctx.session.categoryName = category.name;
      ctx.session.step = 'enter_amount';
      ctx.reply(`Введи сумму (только цифры):`, Markup.keyboard([['❌ Отмена']]).resize());
    } else {
      ctx.reply('Пожалуйста, выбери категорию из списка выше.');
    }
    return;
  }
  
  // Если пользователь на шаге ввода суммы
  if (ctx.session?.step === 'enter_amount') {
    const amount = parseFloat(text.replace(',', '.'));
    
    if (isNaN(amount) || amount <= 0) {
      ctx.reply('Пожалуйста, введи корректную сумму (только цифры):');
      return;
    }
    
    ctx.session.amount = amount;
    ctx.session.step = 'enter_comment';
    ctx.reply('Добавь комментарий к операции (или напиши "пропустить"):', Markup.keyboard([['❌ Отмена']]).resize());
    return;
  }
  
  // Если пользователь на шаге ввода комментария
  if (ctx.session?.step === 'enter_comment') {
    const comment = text.toLowerCase() === 'пропустить' ? null : text;
    
    const userId = ctx.from.id;
    const type = ctx.session.type;
    const categoryId = ctx.session.categoryId;
    const categoryName = ctx.session.categoryName;
    const amount = ctx.session.amount;
    const isShared = ctx.session.isShared || false;
    const person = ctx.session.person || '';
    
    // Формируем заметку с именем человека
    let finalNote = '';
    if (person) {
      finalNote = `для ${person}`;
      if (comment) {
        finalNote += ` - ${comment}`;
      }
    } else if (comment) {
      finalNote = comment;
    }
    
    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, note, is_shared)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, type, categoryId, amount, finalNote, isShared ? 1 : 0);
    
    const userName = ctx.from.first_name || 'Пользователь';
    const typeText = type === 'income' ? 'доход' : 'расход';
    const sharedText = isShared ? ' 👥 (совместный)' : ' 👤';
    const commentText = comment ? ` - ${comment}` : '';
    const personText = ctx.session?.person ? ` для ${ctx.session.person}` : '';
    
    ctx.reply(`✅ ${userName} добавил ${typeText}${personText}: ${amount}₽ (${categoryName})${commentText}${sharedText}`, mainMenu());
    
    if (isShared) {
      ctx.reply(`💕 Совместная операция! Оба видите эту запись в общем отчете.`);
    } else {
      ctx.reply(`📊 Все операции видны обоим в общем отчете!`);
    }
    
    ctx.session = {};
    return;
  }
  
  // Быстрый ввод: "+1200 зарплата" or "-350 кафе"
  const m = text.match(/^([+\-])\s*(\d+(?:[.,]\d{1,2})?)(?:\s+(.+))?$/);
  if (m) {
    const sign = m[1] === '+' ? 1 : -1;
    const amount = Math.abs(parseFloat(m[2].replace(',', '.')));
    const note = m[3]?.trim() || null;

    const type = sign > 0 ? 'income' : 'expense';
    const userId = ctx.from.id;
    
    // check if it's a shared expense
    const isShared = note && (
      note.toLowerCase().includes('на двоих') || 
      note.toLowerCase().includes('свидание') ||
      note.toLowerCase().includes('подарки')
    );

    // try map note to category by name (optional)
    let categoryId = null;
    if (note) {
      const cat = db.prepare(`
        SELECT id FROM categories
        WHERE lower(name) = lower(?)
        AND type = ?
        LIMIT 1
      `).get(note, type);
      if (cat) categoryId = cat.id;
    }

    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, note, is_shared)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, type, categoryId, amount, note, isShared ? 1 : 0);

    const userName = ctx.from.first_name || 'Пользователь';
    const sharedText = isShared ? ' 👥' : ' 👤';
    
    ctx.reply(`✅ ${userName} добавил ${type === 'income' ? 'доход' : 'расход'}: ${amount}₽${note ? ` (${note})` : ''}${sharedText}`, mainMenu());
    
    // notify about shared expense
    if (isShared) {
      ctx.reply(`💕 Совместный расход! Оба видите эту запись в общем отчете.`);
    } else {
      ctx.reply(`📊 Все траты видны обоим в общем отчете!`);
    }
  }
});

bot.launch().then(() => {
  console.log('Bot is running (long polling)…');
});

// graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
