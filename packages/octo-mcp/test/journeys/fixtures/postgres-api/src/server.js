import express from 'express';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.use(express.json());

// Orders join their customer, and a report sums revenue by month.
app.get('/orders/:id', async (request, response) => {
  const { rows } = await pool.query(
    'SELECT o.*, c.name AS customer FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1',
    [request.params.id],
  );
  response.json(rows[0] ?? null);
});

app.post('/orders', async (request, response) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('INSERT INTO orders (customer_id, total) VALUES ($1, $2) RETURNING id', [
      request.body.customerId,
      request.body.total,
    ]);
    await client.query('UPDATE customers SET order_count = order_count + 1 WHERE id = $1', [request.body.customerId]);
    await client.query('COMMIT');
    response.status(201).json(rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.get('/reports/revenue', async (_request, response) => {
  const { rows } = await pool.query(
    "SELECT date_trunc('month', created_at) AS month, sum(total) FROM orders GROUP BY 1 ORDER BY 1",
  );
  response.json(rows);
});

app.listen(process.env.PORT ?? 3000);
