/**
 * Optional demo data. The application never runs this by itself.
 *
 *   node scripts/seed-demo.mjs           fill an empty database
 *   node scripts/seed-demo.mjs --reset   delete ALL members, rounds and history first
 *   node scripts/seed-demo.mjs --clear   only delete (keeps administrators and settings)
 */
import "dotenv/config";
import { randomBytes, randomInt, scryptSync } from "node:crypto";
import pg from "pg";

const DEMO_PLAYER = { username: "oyuncu", password: "oyuncu123", fullName: "Demo Oyuncu" };

const PEOPLE = [
  ["ayse_k", "Ayşe Kaya"], ["mehmet34", "Mehmet Yılmaz"], ["zeynep.d", "Zeynep Demir"], ["emre_c", "Emre Çelik"],
  ["elif06", "Elif Şahin"], ["burak.y", "Burak Yıldız"], ["fatma_o", "Fatma Öztürk"], ["can35", "Can Aydın"],
  ["selin_a", "Selin Arslan"], ["murat.d", "Murat Doğan"], ["derya_k", "Derya Kılıç"], ["ahmet61", "Ahmet Aslan"],
  ["gamze_c", "Gamze Çetin"], ["oguz_kara", "Oğuz Kara"], ["merve.k", "Merve Koç"], ["serkan_k", "Serkan Kurt"],
  ["ece_ozkan", "Ece Özkan"], ["hakan16", "Hakan Şimşek"], ["busra_p", "Büşra Polat"], ["tolga_e", "Tolga Erdoğan"],
  ["nazli_g", "Nazlı Güneş"], ["kerem07", "Kerem Yavuz"], ["pinar.a", "Pınar Aktaş"], ["onur_t", "Onur Taş"],
  ["sibel_b", "Sibel Bulut"], ["yusuf55", "Yusuf Acar"], ["irem_s", "İrem Sezer"], ["volkan_g", "Volkan Güler"],
  ["cagla_u", "Çağla Uysal"], ["deniz_bay", "Deniz Baysal"], ["kaan_er", "Kaan Er"], ["asli_t", "Aslı Tekin"],
];

const PRICE = 2;
const PRIZE = 2000;
const CELLS = 1250;
const DAY = 86_400_000;
const now = Date.now();

function hash(password) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

async function insertMany(table, columns, rows) {
  for (let start = 0; start < rows.length; start += 1000) {
    const values = [];
    const tuples = rows.slice(start, start + 1000).map(
      (row) => `(${row.map((value) => `$${values.push(value)}`).join(",")})`,
    );
    await client.query(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${tuples.join(",")}`, values);
  }
}

async function main() {
  const reset = process.argv.includes("--reset");
  const clear = process.argv.includes("--clear");

  await client.query("BEGIN");
  if (reset || clear) {
    await client.query("DELETE FROM support_messages");
    await client.query("DELETE FROM support_threads");
    await client.query("DELETE FROM payment_requests");
    await client.query("DELETE FROM withdrawal_requests");
    // round_distributions is append-only (update/delete triggers), so reset it via TRUNCATE.
    await client.query("TRUNCATE round_distributions, round_participants, tickets, transactions, rounds, sessions RESTART IDENTITY");
    await client.query("UPDATE settings SET prize_pool = 0 WHERE id = 1");
    await client.query("DELETE FROM users WHERE role <> 'admin'");
  }
  if (clear) return "Üyeler, eller ve işlem geçmişi silindi.";

  const existing = await client.query(
    "SELECT (SELECT count(*) FROM users WHERE role = 'member')::int AS members, (SELECT count(*) FROM rounds)::int AS rounds",
  );
  if (existing.rows[0].members || existing.rows[0].rounds) {
    throw new Error("Veritabanı boş değil. Her şeyi silip yeniden oluşturmak için --reset kullanın.");
  }

  await client.query("INSERT INTO settings (id) VALUES (1) ON CONFLICT DO NOTHING");
  let admin = (await client.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")).rows[0];
  if (!admin) {
    const username = process.env.ADMIN_USERNAME || "admin";
    admin = (
      await client.query(
        "INSERT INTO users (username, username_key, password_hash, full_name, phone, role) VALUES ($1,$2,$3,'Sistem Yöneticisi','-','admin') RETURNING id",
        [username, username.toLowerCase(), hash(process.env.ADMIN_PASSWORD || "WoltAdmin2026!")],
      )
    ).rows[0];
  }

  // Members joined over the last two weeks. Only the demo player has a known password.
  const members = [];
  const people = [[DEMO_PLAYER.username, DEMO_PLAYER.fullName], ...PEOPLE];
  for (const [index, [username, fullName]] of people.entries()) {
    const daysAgo = index < 18 ? 13 - (index % 4) : Math.max(0, 10 - Math.floor((index - 18) * 0.75));
    const createdAt = now - daysAgo * DAY - randomInt(3_600_000, 6 * 3_600_000);
    const password = index === 0 ? DEMO_PLAYER.password : randomBytes(18).toString("hex");
    const { rows } = await client.query(
      "INSERT INTO users (username, username_key, password_hash, full_name, phone, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
      [username, username.toLowerCase(), hash(password), fullName, `05${randomInt(30, 56)}${randomInt(1_000_000, 9_999_999)}`, new Date(createdAt)],
    );
    members.push({ id: rows[0].id, createdAt, balance: 0, lastTx: createdAt });
  }

  const ledger = [];
  const record = (member, type, amount, at, extra = {}) => {
    member.balance += amount;
    member.lastTx = at;
    ledger.push([member.id, type, amount, member.balance, extra.roundId ?? null, extra.cell ?? null, extra.note ?? null, extra.actor ?? null, new Date(at)]);
  };
  const load = (member, amount, at, note = null) =>
    record(member, "load", amount, Math.max(at, member.lastTx + 1000), { actor: admin.id, note });

  // Past rounds, oldest first so that round numbers follow time.
  const starts = [];
  for (let daysAgo = 11; daysAgo >= 0; daysAgo--) {
    const count = 4 + Math.floor((11 - daysAgo) / 3) + randomInt(0, 3);
    for (let i = 0; i < count; i++) {
      const start = now - daysAgo * DAY - randomInt(20 * 60_000, 20 * 3_600_000);
      starts.push(start);
    }
  }
  starts.sort((a, b) => a - b);

  let sold = 0;
  let winners = 0;
  for (const start of starts) {
    const eligible = members.filter((m) => m.createdAt < start - 3_600_000);
    if (eligible.length < 4) continue;
    const pool = [...eligible];
    const buyers = Array.from({ length: randomInt(3, Math.min(12, pool.length)) }, () => pool.splice(randomInt(pool.length), 1)[0]);
    const free = Array.from({ length: CELLS }, (_, i) => i + 1);
    const picks = [];
    for (const buyer of buyers) {
      const count = randomInt(5, 70);
      const cost = count * PRICE;
      if (buyer.balance < cost) load(buyer, Math.ceil((cost + 100) / 250) * 250, start - randomInt(60_000, 900_000));
      for (let i = 0; i < count; i++) {
        picks.push({ buyer, cell: free.splice(randomInt(free.length), 1)[0] });
      }
    }

    const winningCell = randomInt(1, CELLS + 1);
    const winning = picks.find((p) => p.cell === winningCell);
    const { rows } = await client.query(
      `INSERT INTO rounds (status, started_at, selection_ends_at, draw_at, ends_at, price, prize, sold_count, winning_cell, winner_user_id, drawn_at)
       VALUES ('drawn',$1,$2,$3,$4,$5,$6,$7,$8,$9,$3) RETURNING id`,
      [new Date(start), new Date(start + 75_000), new Date(start + 80_000), new Date(start + 90_000), PRICE, PRIZE, picks.length, winningCell, winning?.buyer.id ?? null],
    );
    const roundId = rows[0].id;

    const tickets = [];
    picks.forEach((pick, i) => {
      const at = start + 500 + Math.floor((i / picks.length) * 73_000);
      tickets.push([roundId, pick.buyer.id, pick.cell, PRICE, new Date(at)]);
      record(pick.buyer, "purchase", -PRICE, at, { roundId, cell: pick.cell });
    });
    await insertMany("tickets", ["round_id", "user_id", "cell", "price", "created_at"], tickets);
    sold += picks.length;

    if (winning) {
      record(winning.buyer, "prize", PRIZE, start + 80_000, { roundId, cell: winningCell });
      winners++;
    }
  }

  load(members[0], Math.max(500, 750 - members[0].balance), now - 600_000, "Demo hesabı");
  // Two recent sign-ups without credits and one suspended account, to exercise the filters.
  const suspended = members[9];
  ledger.push([suspended.id, "status_change", 0, suspended.balance, null, null, "Hesap donduruldu", admin.id, new Date(now - 3_000_000)]);

  ledger.sort((a, b) => a[8] - b[8]);
  await insertMany(
    "transactions",
    ["user_id", "type", "amount", "balance_after", "round_id", "cell", "note", "actor_id", "created_at"],
    ledger,
  );
  for (const member of members) {
    const lastLogin = new Date(Math.max(member.createdAt, now - randomInt(60_000, 3 * DAY)));
    await client.query("UPDATE users SET balance = $1, last_login_at = $2, status = $3 WHERE id = $4", [
      member.balance,
      lastLogin,
      member === suspended ? "suspended" : "active",
      member.id,
    ]);
  }

  return `Demo verisi hazır: ${members.length} üye, ${starts.length} el, ${sold} satılan kare, ${winners} kazanan.\nDemo oyuncu: ${DEMO_PLAYER.username} / ${DEMO_PLAYER.password}`;
}

await client.connect();
try {
  const message = await main();
  await client.query("COMMIT");
  console.log(message);
} catch (error) {
  await client.query("ROLLBACK");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
