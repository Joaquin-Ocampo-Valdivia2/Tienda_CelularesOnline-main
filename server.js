const path = require('node:path');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const connectPgSimple = require('connect-pg-simple');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const session = require('express-session');
const helmet = require('helmet');
const { Pool } = require('pg');

dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config({ path: path.join(__dirname, '.env.local'), override: true });

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;
const sessionSecret = process.env.SESSION_SECRET;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: true } : undefined
});
const PgSession = connectPgSimple(session);
const HttpError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
};
const asyncRoute = handler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      frameSrc: ["'self'", 'https://maps.google.com', 'https://www.google.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: '32kb' }));
app.use(session({
  name: 'yovicell.sid',
  store: new PgSession({
    pool,
    tableName: 'user_sessions',
    createTableIfMissing: false
  }),
  secret: sessionSecret || 'local-development-secret-change-this-before-deploying',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

function requireSameOrigin(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  const expected = `${req.protocol}://${req.get('host')}`;
  if (origin && origin !== expected) return next(new HttpError(403, 'Origen no permitido.'));
  if (isProduction && !origin) return next(new HttpError(403, 'La solicitud debe provenir de la tienda.'));
  next();
}

app.use('/api', requireSameOrigin);

function requireUser(req, res, next) {
  if (!req.session.user) return next(new HttpError(401, 'Inicia sesión para continuar.'));
  next();
}

function requireAdmin(req, res, next) {
  if (req.session.user?.role !== 'admin') return next(new HttpError(403, 'Esta acción requiere permisos de administrador.'));
  next();
}

function text(value, field, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new HttpError(400, `${field} es obligatorio y debe tener hasta ${max} caracteres.`);
  }
  return value.trim();
}

function number(value, field, { min = 0, max = 100000000 } = {}) {
  if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) {
    throw new HttpError(400, `${field} tiene un valor inválido.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new HttpError(400, `${field} tiene un valor inválido.`);
  }
  return parsed;
}

function integer(value, field, { min = 0, max = 1000000 } = {}) {
  const parsed = number(value, field, { min, max });
  if (!Number.isInteger(parsed)) throw new HttpError(400, `${field} debe ser un número entero.`);
  return parsed;
}

function color(value) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new HttpError(400, 'El color del producto no es válido.');
  }
  return value;
}

function productShape(row) {
  return {
    id: row.id,
    marca: row.marca,
    modelo: row.modelo,
    gb: row.gb,
    precio: Number(row.precio),
    stock: row.stock,
    color: row.color
  };
}

function saleShape(row) {
  return {
    id: row.id,
    fecha: row.fecha,
    producto: row.producto,
    comprador: row.comprador,
    contacto: row.contacto,
    imei: row.imei,
    precio: Number(row.precio),
    garantia: row.garantia,
    vendedor: row.vendedor
  };
}

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(32) NOT NULL UNIQUE,
      display_name VARCHAR(80) NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(16) NOT NULL CHECK (role IN ('admin', 'staff')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS products (
      id BIGSERIAL PRIMARY KEY,
      brand VARCHAR(80) NOT NULL,
      model VARCHAR(120) NOT NULL,
      memory VARCHAR(40) NOT NULL,
      price NUMERIC(12, 2) NOT NULL CHECK (price > 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      color CHAR(7) NOT NULL DEFAULT '#4f8bff',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS sales (
      id BIGSERIAL PRIMARY KEY,
      product_id BIGINT NOT NULL REFERENCES products(id),
      product_name VARCHAR(220) NOT NULL,
      customer VARCHAR(120) NOT NULL,
      contact VARCHAR(80) NOT NULL,
      imei VARCHAR(80) NOT NULL,
      price NUMERIC(12, 2) NOT NULL CHECK (price > 0),
      warranty_months INTEGER NOT NULL CHECK (warranty_months BETWEEN 1 AND 60),
      seller_id BIGINT NOT NULL REFERENCES users(id),
      seller_name VARCHAR(80) NOT NULL,
      sold_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS sales_sold_at_idx ON sales (sold_at DESC);
    CREATE INDEX IF NOT EXISTS sales_imei_idx ON sales (imei);
    CREATE TABLE IF NOT EXISTS user_sessions (
      sid VARCHAR NOT NULL PRIMARY KEY,
      sess JSON NOT NULL,
      expire TIMESTAMP(6) NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_sessions_expire_idx ON user_sessions (expire);
  `);

  const bootstrapUsername = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim().toLowerCase();
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const bootstrapName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Administrador';
  if (bootstrapUsername && bootstrapPassword) {
    if (!/^[a-z0-9._-]{3,32}$/.test(bootstrapUsername) || bootstrapPassword.length < 12) {
      throw new Error('Las credenciales iniciales deben tener usuario válido y contraseña de al menos 12 caracteres.');
    }
    const hash = await bcrypt.hash(bootstrapPassword, 12);
    await pool.query(
      `INSERT INTO users (username, display_name, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (username) DO NOTHING`,
      [bootstrapUsername, bootstrapName, hash]
    );
  }

  const admins = await pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'");
  if (admins.rows[0].count === 0) {
    throw new Error('Configura BOOTSTRAP_ADMIN_USERNAME y BOOTSTRAP_ADMIN_PASSWORD para crear el primer administrador.');
  }

  const products = await pool.query('SELECT COUNT(*)::int AS count FROM products');
  if (products.rows[0].count === 0) {
    await pool.query(`
      INSERT INTO products (brand, model, memory, price, stock, color) VALUES
      ('Samsung', 'Galaxy A55', '128 GB', 2890, 5, '#4f8bff'),
      ('Samsung', 'Galaxy A15', '128 GB', 1350, 8, '#2de2e6'),
      ('Xiaomi', 'Redmi Note 13', '256 GB', 1990, 2, '#ff4f8b'),
      ('Xiaomi', 'Poco X6', '256 GB', 2450, 0, '#ffd23f'),
      ('Motorola', 'Moto G54', '128 GB', 1620, 6, '#8f6bff'),
      ('Apple', 'iPhone 13', '128 GB', 4990, 3, '#ff7a59')
    `);
  }
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos e inténtalo otra vez.' }
});

app.get('/api/health', asyncRoute(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.get('/api/products', asyncRoute(async (req, res) => {
  const result = await pool.query(`
    SELECT id, brand AS marca, model AS modelo, memory AS gb, price AS precio, stock, color
    FROM products ORDER BY id
  `);
  res.json(result.rows.map(productShape));
}));

app.post('/api/login', loginLimiter, asyncRoute(async (req, res) => {
  const username = text(req.body?.username, 'Usuario', 32).toLowerCase();
  const password = text(req.body?.password, 'Contraseña', 200);
  const result = await pool.query(
    'SELECT id, username, display_name, password_hash, role FROM users WHERE username = $1',
    [username]
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }
  await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
  req.session.user = { id: user.id, username: user.username, name: user.display_name, role: user.role };
  res.json({ user: req.session.user });
}));

app.get('/api/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

app.post('/api/logout', requireUser, asyncRoute(async (req, res) => {
  await new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
  res.clearCookie('yovicell.sid', { httpOnly: true, secure: isProduction, sameSite: 'lax' });
  res.status(204).end();
}));

app.post('/api/users', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const username = text(req.body?.username, 'Usuario', 32).toLowerCase();
  const name = text(req.body?.name, 'Nombre', 80);
  const password = text(req.body?.password, 'Contraseña', 200);
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new HttpError(400, 'El usuario debe tener 3–32 caracteres: letras minúsculas, números, punto, guion o guion bajo.');
  }
  if (password.length < 12) throw new HttpError(400, 'La contraseña debe tener al menos 12 caracteres.');
  const hash = await bcrypt.hash(password, 12);
  try {
    const result = await pool.query(
      `INSERT INTO users (username, display_name, password_hash, role)
       VALUES ($1, $2, $3, 'staff')
       RETURNING id, username, display_name AS name, role`,
      [username, name, hash]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') throw new HttpError(409, 'Ese nombre de usuario ya existe.');
    throw error;
  }
}));

app.get('/api/users', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const result = await pool.query(
    'SELECT id, username, display_name AS name, role, created_at AS "createdAt" FROM users ORDER BY id'
  );
  res.json(result.rows);
}));

app.post('/api/products', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const marca = text(req.body?.marca, 'Marca', 80);
  const modelo = text(req.body?.modelo, 'Modelo', 120);
  const gb = text(req.body?.gb, 'Memoria', 40);
  const precio = number(req.body?.precio, 'Precio', { min: 0.01 });
  const stock = integer(req.body?.stock, 'Stock');
  const productColor = color(req.body?.color || '#4f8bff');
  const result = await pool.query(
    `INSERT INTO products (brand, model, memory, price, stock, color)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, brand AS marca, model AS modelo, memory AS gb, price AS precio, stock, color`,
    [marca, modelo, gb, precio, stock, productColor]
  );
  res.status(201).json(productShape(result.rows[0]));
}));

app.patch('/api/products/:id/stock', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const id = integer(req.params.id, 'Producto', { min: 1 });
  const amount = integer(req.body?.amount, 'Aumento de stock', { min: 1, max: 100000 });
  const result = await pool.query(
    `UPDATE products SET stock = stock + $1 WHERE id = $2
     RETURNING id, brand AS marca, model AS modelo, memory AS gb, price AS precio, stock, color`,
    [amount, id]
  );
  if (!result.rowCount) throw new HttpError(404, 'No se encontró el producto.');
  res.json(productShape(result.rows[0]));
}));

app.get('/api/sales', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const result = await pool.query(`
    SELECT id, sold_at AS fecha, product_name AS producto, customer AS comprador,
           contact AS contacto, imei, price AS precio, warranty_months AS garantia,
           seller_name AS vendedor
    FROM sales ORDER BY sold_at DESC, id DESC
  `);
  res.json(result.rows.map(saleShape));
}));

app.post('/api/sales', requireUser, asyncRoute(async (req, res) => {
  const productId = integer(req.body?.productId, 'Producto', { min: 1 });
  const customer = text(req.body?.comprador, 'Comprador', 120);
  const contact = text(req.body?.contacto, 'Contacto', 80);
  const imei = text(req.body?.imei, 'IMEI', 80);
  const price = number(req.body?.precio, 'Precio', { min: 0.01 });
  const warranty = integer(req.body?.garantia, 'Garantía', { min: 1, max: 60 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const productResult = await client.query(
      'SELECT id, brand, model, memory, stock FROM products WHERE id = $1 FOR UPDATE',
      [productId]
    );
    const product = productResult.rows[0];
    if (!product) throw new HttpError(404, 'No se encontró el producto.');
    if (product.stock < 1) throw new HttpError(409, 'El producto ya no tiene unidades disponibles.');
    await client.query('UPDATE products SET stock = stock - 1 WHERE id = $1', [productId]);
    const saleResult = await client.query(
      `INSERT INTO sales
       (product_id, product_name, customer, contact, imei, price, warranty_months, seller_id, seller_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, sold_at AS fecha, product_name AS producto, customer AS comprador,
                 contact AS contacto, imei, price AS precio, warranty_months AS garantia,
                 seller_name AS vendedor`,
      [
        product.id,
        `${product.brand} ${product.model} (${product.memory})`,
        customer,
        contact,
        imei,
        price,
        warranty,
        req.session.user.id,
        req.session.user.name
      ]
    );
    await client.query('COMMIT');
    res.status(201).json(saleShape(saleResult.rows[0]));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.get('/api/warranties', requireUser, asyncRoute(async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const result = await pool.query(
    `SELECT id, sold_at AS fecha, product_name AS producto, customer AS comprador,
            contact AS contacto, imei, warranty_months AS garantia, seller_name AS vendedor,
            sold_at + (warranty_months * INTERVAL '1 month') AS "vence"
     FROM sales
     WHERE $1 = '' OR customer ILIKE $2 OR contact ILIKE $2 OR imei ILIKE $2
     ORDER BY sold_at DESC`,
    [query, `%${query}%`]
  );
  res.json(result.rows.map(row => ({ ...saleShape(row), vence: row.vence })));
}));

app.get('/api/dashboard', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const [summary, days, lowStock, inventory] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*) FILTER (
          WHERE (sold_at AT TIME ZONE 'America/La_Paz')::date =
                (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date
        )::int AS today,
        COALESCE(SUM(price) FILTER (
          WHERE date_trunc('month', sold_at AT TIME ZONE 'America/La_Paz') =
                date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')
        ), 0) AS revenue
      FROM sales
    `),
    pool.query(`
      WITH dates AS (
        SELECT generate_series(
          (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date - 6,
          (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date,
          INTERVAL '1 day'
        )::date AS day
      )
      SELECT dates.day::text AS day, COUNT(sales.id)::int AS count
      FROM dates LEFT JOIN sales
        ON (sales.sold_at AT TIME ZONE 'America/La_Paz')::date = dates.day
      GROUP BY dates.day ORDER BY dates.day
    `),
    pool.query('SELECT id, brand AS marca, model AS modelo, stock FROM products WHERE stock <= 2 ORDER BY stock, brand'),
    pool.query('SELECT COALESCE(SUM(stock), 0)::int AS count FROM products')
  ]);
  res.json({
    today: summary.rows[0].today,
    revenue: Number(summary.rows[0].revenue),
    stock: inventory.rows[0].count,
    days: days.rows.map(row => ({ day: row.day, count: row.count })),
    lowStock: lowStock.rows
  });
}));

app.get('/css/:file', (req, res, next) => {
  if (req.params.file !== 'styles.css') return next();
  res.sendFile(path.join(__dirname, 'css', 'styles.css'));
});
app.get('/js/:file', (req, res, next) => {
  if (req.params.file !== 'app.js') return next();
  res.sendFile(path.join(__dirname, 'js', 'app.js'));
});
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/index.html', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/login.html', (req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/panel.html', (req, res) => res.sendFile(path.join(__dirname, 'panel.html')));
app.get('/vendedor.html', (req, res) => res.sendFile(path.join(__dirname, 'vendedor.html')));

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta de API no encontrada.' }));
app.use((req, res) => res.status(404).send('Página no encontrada.'));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  res.status(status).json({
    error: status === 500 ? 'Ocurrió un error interno. Inténtalo más tarde.' : error.message
  });
});

async function start() {
  if (!process.env.DATABASE_URL) throw new Error('Falta configurar DATABASE_URL.');
  if (isProduction && (!sessionSecret || sessionSecret.length < 32)) {
    throw new Error('SESSION_SECRET debe tener al menos 32 caracteres en producción.');
  }
  await pool.query('SELECT 1');
  await initializeDatabase();
  app.listen(port, '0.0.0.0', () => console.log(`Yovicell listo en el puerto ${port}.`));
}

start().catch(async error => {
  console.error('No se pudo iniciar Yovicell:', error);
  await pool.end();
  process.exitCode = 1;
});

process.on('SIGTERM', () => {
  pool.end().finally(() => process.exit(0));
});
