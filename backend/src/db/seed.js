// Synthetic demo data (no real people or financial data). Dates are relative to "today" so the demo always looks current.
// Usage: npm run seed   (runs migrations with --reset first when called via npm run db:reset)
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
require('../lib/pgtypes');
const { Client } = require('pg');
const config = require('../config');
const rent = require('../lib/rent');
const storage = require('../integrations/storage');

const PASSWORD = 'Password@123';
const IMG = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1200&q=70`;

const USERS = [
  ['admin@propertysphere.dev', 'Aarav Mehta', 'admin'],
  ['owner@propertysphere.dev', 'Priya Sharma', 'owner'],
  ['owner2@propertysphere.dev', 'Rohan Kapoor', 'owner'],
  ['broker@propertysphere.dev', 'Neha Verma', 'broker'],
  ['broker2@propertysphere.dev', 'Siddharth Jain', 'broker'],
  ['fm@propertysphere.dev', 'Vikram Singh', 'facility_manager'],
  ['fm2@propertysphere.dev', 'Anjali Rao', 'facility_manager'],
  ['tenant@propertysphere.dev', 'Karan Malhotra', 'tenant'],
  ['tenant2@propertysphere.dev', 'Sneha Iyer', 'tenant'],
  ['tenant3@propertysphere.dev', 'Arjun Nair', 'tenant'],
  ['tenant4@propertysphere.dev', 'Meera Joshi', 'tenant'],
  ['tenant5@propertysphere.dev', 'Rahul Bhatia', 'tenant'],
  ['tenant6@propertysphere.dev', 'Pooja Reddy', 'tenant'],
  ['tenant7@propertysphere.dev', 'Aditya Kulkarni', 'tenant'],
  ['tenant8@propertysphere.dev', 'Kavya Menon', 'tenant'],
  ['tenant9@propertysphere.dev', 'Nikhil Saxena', 'tenant'],
  ['tenant10@propertysphere.dev', 'Ritu Chawla', 'tenant'],
  ['tenant11@propertysphere.dev', 'Farhan Qureshi', 'tenant'],
  ['prospect@propertysphere.dev', 'Ishita Gupta', 'prospect'],
  ['prospect2@propertysphere.dev', 'Dev Patel', 'prospect'],
  ['prospect3@propertysphere.dev', 'Tanya Arora', 'prospect'],
];

// [name, type, address, city, state, lat, lng, image, owner, broker, purchasePrice, opex, yearBuilt, amenities, units[[no, bd, ba, sqft, rent, dep]]]
const PROPERTIES = [
  ['Skyline Residences', 'apartment', '14 Residency Road, Ashok Nagar', 'Bengaluru', 'Karnataka', 12.9667, 77.6050, '1545324418-cc1a3fa10c00', 'owner', 'broker', 42000000, 420000, 2018,
    ['Gym', 'Swimming pool', 'Power backup', 'Covered parking', '24x7 security'], [['A-101', 2, 2, 1150, 38000, 114000], ['A-204', 3, 3, 1620, 52000, 156000], ['B-302', 2, 2, 1180, 39500, 118500], ['B-405', 1, 1, 720, 26000, 78000]]],
  ['Indiranagar Garden Villa', 'villa', '7 HAL 2nd Stage, Indiranagar', 'Bengaluru', 'Karnataka', 12.9784, 77.6408, '1613490493576-7fde63acd811', 'owner', 'broker', 68000000, 610000, 2015,
    ['Private garden', 'Modular kitchen', 'Servant room', 'EV charging'], [['Villa', 4, 4, 3200, 145000, 435000]]],
  ['Whitefield Tech Park Studios', 'studio', '88 ITPL Main Road, Whitefield', 'Bengaluru', 'Karnataka', 12.9698, 77.7500, '1522708323590-d24dbb6b0267', 'owner2', 'broker2', 18500000, 240000, 2021,
    ['Co-working lounge', 'High-speed Wi-Fi', 'Laundry', 'Cafeteria'], [['S-01', 0, 1, 420, 18500, 37000], ['S-02', 0, 1, 420, 18500, 37000], ['S-03', 1, 1, 560, 22000, 44000]]],
  ['Marine Drive Heights', 'apartment', '112 Marine Drive, Churchgate', 'Mumbai', 'Maharashtra', 18.9440, 72.8231, '1512917774080-9991f1c4c750', 'owner', 'broker', 95000000, 980000, 2012,
    ['Sea view', 'Concierge', 'Rooftop deck', 'Valet parking'], [['1201', 3, 3, 1850, 185000, 555000], ['903', 2, 2, 1250, 125000, 375000]]],
  ['Bandra Bay Apartments', 'apartment', '23 Carter Road, Bandra West', 'Mumbai', 'Maharashtra', 19.0650, 72.8227, '1502672260266-1c1ef2d93688', 'owner2', 'broker', 54000000, 520000, 2016,
    ['Gym', 'Clubhouse', 'Power backup'], [['301', 2, 2, 980, 92000, 276000], ['502', 1, 1, 640, 65000, 195000], ['704', 3, 2, 1400, 140000, 420000]]],
  ['Koregaon Park Residency', 'apartment', '5 North Main Road, Koregaon Park', 'Pune', 'Maharashtra', 18.5362, 73.8940, '1493809842364-78817add7ffb', 'owner', 'broker', 26000000, 280000, 2019,
    ['Swimming pool', 'Jogging track', 'Kids play area'], [['C-11', 2, 2, 1100, 34000, 102000], ['C-24', 3, 2, 1450, 45000, 135000]]],
  ['Hinjewadi Smart Homes', 'apartment', 'Phase 2, Rajiv Gandhi Infotech Park, Hinjewadi', 'Pune', 'Maharashtra', 18.5913, 73.7389, '1560448204-e02f11c3d0e2', 'owner2', 'broker2', 15500000, 190000, 2022,
    ['Smart locks', 'Solar water heating', 'Gym'], [['T1-604', 2, 2, 980, 24000, 72000], ['T2-1102', 1, 1, 650, 17000, 51000]]],
  ['Golf Course Road Penthouse', 'apartment', 'Sector 54, Golf Course Road', 'Gurugram', 'Haryana', 28.4380, 77.1010, '1600596542815-ffad4c1539a9', 'owner', 'broker', 72000000, 690000, 2017,
    ['Private terrace', 'Golf view', 'Concierge', 'Home automation'], [['PH-1', 4, 5, 4100, 230000, 690000]]],
  ['Cyber City Corporate Suites', 'commercial', 'DLF Cyber City, Phase 2', 'Gurugram', 'Haryana', 28.4950, 77.0890, '1497366216548-37526070297c', 'owner2', 'broker', 88000000, 1100000, 2014,
    ['Reception', 'Conference rooms', 'Power backup', 'Fire safety'], [['Suite 410', 0, 2, 2400, 210000, 1260000], ['Suite 612', 0, 2, 1800, 160000, 960000]]],
  ['Jubilee Hills Manor', 'house', 'Road No. 36, Jubilee Hills', 'Hyderabad', 'Telangana', 17.4310, 78.4070, '1568605114967-8130f3a36994', 'owner', 'broker2', 48000000, 450000, 2011,
    ['Lawn', 'Home theatre', 'Covered parking'], [['House', 4, 4, 3600, 120000, 360000]]],
  ['HITEC City Lofts', 'apartment', 'Madhapur, HITEC City', 'Hyderabad', 'Telangana', 17.4483, 78.3915, '1484154218962-a197022b5858', 'owner2', 'broker2', 21000000, 230000, 2020,
    ['Gym', 'Rooftop cafe', 'Bike parking'], [['L-201', 2, 2, 1050, 32000, 96000], ['L-305', 1, 1, 700, 22500, 67500]]],
  ['Sector 17 Heritage Homes', 'house', 'House 42, Sector 17-A', 'Chandigarh', 'Chandigarh', 30.7410, 76.7820, '1570129477492-45c003edd2be', 'owner', 'broker', 22000000, 200000, 2009,
    ['Garden', 'Garage', 'Rainwater harvesting'], [['Ground floor', 3, 2, 1800, 42000, 126000], ['First floor', 2, 2, 1400, 33000, 99000]]],
];

async function seed({ databaseUrl = config.databaseUrl, quiet = false } = {}) {
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  const log = (...a) => !quiet && console.log(...a);
  const q = (t, p) => db.query(t, p);
  try {
    await q('BEGIN');
    const today = rent.today();
    const monthStart = (offset) => { const d = rent.parseDate(today); return rent.fmt(rent.addMonths(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)), offset)); };
    const daysFromNow = (n) => rent.fmt(rent.addDays(rent.parseDate(today), n));

    const hash = await bcrypt.hash(PASSWORD, 10);
    const U = {};
    for (const [email, name, role] of USERS) {
      const { rows } = await q(`INSERT INTO users (email, password_hash, full_name, phone, role_id) VALUES ($1,$2,$3,$4,(SELECT id FROM roles WHERE code=$5)) RETURNING id`,
        [email, hash, name, `+91 9${String(Math.abs(crypto.createHash('md5').update(email).digest().readInt32BE())).padStart(9, '0').slice(0, 9)}`, role]);
      U[email.split('@')[0]] = rows[0].id;
    }

    const units = []; const propIds = [];
    for (const [name, type, address, city, state, lat, lng, img, owner, broker, price, opex, year, amenities, us] of PROPERTIES) {
      const { rows } = await q(
        `INSERT INTO properties (owner_id, broker_id, name, description, property_type, address, city, state, latitude, longitude, image_url, amenities, year_built, purchase_price, annual_operating_cost, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, now() - interval '400 days') RETURNING id`,
        [U[owner], U[broker], name, `${name} is a well-maintained ${type} in ${city} offering ${amenities.slice(0, 3).join(', ').toLowerCase()} and easy access to transit, schools and shopping.`,
          type, address, city, state, lat, lng, IMG(img), amenities, year, price, opex]);
      const pid = rows[0].id; propIds.push({ id: pid, owner: U[owner], broker: U[broker], name, city });
      await q(`INSERT INTO ownership_records (property_id, owner_id, share_percent, start_date) VALUES ($1,$2,100,$3)`, [pid, U[owner], monthStart(-14)]);
      for (const [no, bd, ba, sqft, r, dep] of us) {
        const u = await q(`INSERT INTO units (property_id, unit_number, bedrooms, bathrooms, area_sqft, monthly_rent, security_deposit) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [pid, no, bd, ba, sqft, r, dep]);
        units.push({ id: u.rows[0].id, pid, no, rent: r, dep, prop: name, owner: U[owner], broker: U[broker] });
      }
    }
    const unit = (prop, no) => units.find((u) => u.prop === prop && u.no === no);

    // Active tenancies: [tenant, unit, startOffsetMonths, months, payPattern]  payPattern: paid months except the listed overdue/partial ones
    const ACTIVE = [
      ['tenant', unit('Skyline Residences', 'A-101'), -8, 11, { overdue: [-1], partial: [] }],
      ['tenant2', unit('Marine Drive Heights', '903'), -5, 11, { overdue: [], partial: [] }],
      ['tenant3', unit('Koregaon Park Residency', 'C-11'), -3, 11, { overdue: [], partial: [-1] }],
      ['tenant4', unit('Whitefield Tech Park Studios', 'S-01'), -10, 11, { overdue: [-2, -1], partial: [] }],
      ['tenant5', unit('Bandra Bay Apartments', '301'), -6, 12, { overdue: [], partial: [] }],
      ['tenant6', unit('Cyber City Corporate Suites', 'Suite 410'), -11, 36, { overdue: [], partial: [] }],
      ['tenant7', unit('HITEC City Lofts', 'L-201'), -4, 11, { overdue: [-1], partial: [] }],
      ['tenant8', unit('Indiranagar Garden Villa', 'Villa'), -2, 11, { overdue: [], partial: [] }],
      ['tenant9', unit('Jubilee Hills Manor', 'House'), -7, 11, { overdue: [], partial: [] }],
      ['tenant10', unit('Sector 17 Heritage Homes', 'Ground floor'), -9, 11, { overdue: [-3], partial: [] }],
      ['tenant11', unit('Marine Drive Heights', '1201'), -1, 11, { overdue: [], partial: [] }],
    ];
    const leases = {};
    let k = 0;
    for (const [tKey, un, startOff, months, pattern] of ACTIVE) {
      const start = monthStart(startOff);
      const end = rent.fmt(rent.addDays(rent.addMonths(rent.parseDate(start), months), -1));
      const lst = await q(`INSERT INTO listings (unit_id, title, description, asking_rent, available_from, status, published_at, created_by, created_at)
                           VALUES ($1,$2,$3,$4,$5,'leased',$6,$7,$6) RETURNING id`,
        [un.id, `${un.prop} · ${un.no}`, `Well-kept unit ${un.no} at ${un.prop}.`, un.rent, rent.fmt(rent.addDays(rent.parseDate(start), -20)), rent.fmt(rent.addDays(rent.parseDate(start), -45)), un.broker]);
      const app = await q(`INSERT INTO applications (listing_id, unit_id, applicant_id, status, monthly_income, occupants_count, move_in_date, lease_months, decided_by, decided_at, created_at)
                           VALUES ($1,$2,$3,'approved',$4,2,$5,$6,$7,$8,$8) RETURNING id`,
        [lst.rows[0].id, un.id, U[tKey], un.rent * 3.4, start, months, un.broker, rent.fmt(rent.addDays(rent.parseDate(start), -15))]);
      const l = await q(`INSERT INTO leases (unit_id, tenant_id, application_id, start_date, end_date, monthly_rent, security_deposit, status, signature_status, esign_envelope_id, signed_at, activated_at, created_by, created_at)
                         VALUES ($1,$2,$3,$4,$5,$6,$7,'active','signed',$8,$9,$9,$10,$9) RETURNING id`,
        [un.id, U[tKey], app.rows[0].id, start, end, un.rent, un.dep, `sbx_env_seed${String(++k).padStart(4, '0')}`, rent.fmt(rent.addDays(rent.parseDate(start), -7)), un.broker]);
      const leaseId = l.rows[0].id; leases[tKey] = { id: leaseId, unit: un, start, end };
      await q(`UPDATE units SET status = 'occupied' WHERE id = $1`, [un.id]);
      const tName = USERS.find((x) => x[0].startsWith(tKey + '@'))[1];
      await q(`INSERT INTO occupants (lease_id, full_name, relationship, is_primary) VALUES ($1,$2,'self',TRUE)`, [leaseId, tName]);
      const dep = await q(`INSERT INTO deposits (lease_id, amount, amount_paid, status, held_at) VALUES ($1,$2,$2,'held',$3) RETURNING id`, [leaseId, un.dep, start]);
      await q(`INSERT INTO payments (lease_id, deposit_id, payer_id, kind, amount, method, status, provider_ref, idempotency_key, request_hash, created_at)
               VALUES ($1,$2,$3,'deposit',$4,'bank_transfer','succeeded',$5,$6,'seed',$7)`,
        [leaseId, dep.rows[0].id, U[tKey], un.dep, `sbx_pay_seed_dep${k}`, `seed-dep-${leaseId}`, rent.fmt(rent.addDays(rent.parseDate(start), -5))]);
      // Rent schedule + payments for past periods
      for (const s of rent.buildRentSchedule(start, end, un.rent)) {
        const ins = await q(`INSERT INTO rent_schedules (lease_id, period_start, period_end, due_date, amount_due) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [leaseId, s.period_start, s.period_end, s.due_date, s.amount_due]);
        if (s.due_date > today) continue;
        const offset = Math.round((rent.parseDate(s.due_date) - rent.parseDate(monthStart(0))) / (30.4 * 86400000));
        if (offset === 0 && ['tenant', 'tenant3', 'tenant4', 'tenant7'].includes(tKey)) continue; // current month left pending for demo payments
        if (pattern.overdue.includes(offset)) continue;
        const amt = pattern.partial.includes(offset) ? rent.round2(s.amount_due / 2) : s.amount_due;
        const paidAt = rent.fmt(rent.addDays(rent.parseDate(s.due_date), 2 + (k % 3)));
        await q(`INSERT INTO payments (lease_id, rent_schedule_id, payer_id, kind, amount, method, status, provider_ref, idempotency_key, request_hash, created_at)
                 VALUES ($1,$2,$3,'rent',$4,$5,'succeeded',$6,$7,'seed',$8)`,
          [leaseId, ins.rows[0].id, U[tKey], amt, ['upi', 'bank_transfer', 'card'][k % 3], `sbx_pay_seed_${crypto.randomBytes(5).toString('hex')}`, `seed-rent-${ins.rows[0].id}`, paidAt]);
        await q(`UPDATE rent_schedules SET amount_paid = $2, status = $3 WHERE id = $1`, [ins.rows[0].id, amt, amt >= s.amount_due ? 'paid' : 'partially_paid']);
      }
    }

    // A concluded tenancy with a settled deposit (history)
    {
      const un = unit('Skyline Residences', 'B-302');
      const start = monthStart(-16); const end = rent.fmt(rent.addDays(rent.addMonths(rent.parseDate(start), 11), -1));
      const l = await q(`INSERT INTO leases (unit_id, tenant_id, start_date, end_date, monthly_rent, security_deposit, status, signature_status, signed_at, activated_at, created_by, application_id)
                         VALUES ($1,$2,$3::date,$4,$5,$6,'expired','signed',$3::date::timestamptz,$3::date::timestamptz,$7, NULL) RETURNING id`, [un.id, U.tenant3, start, end, 36000, 108000, un.broker]);
      await q(`INSERT INTO deposits (lease_id, amount, amount_paid, deductions, refunded_amount, deduction_reason, status, held_at, settled_at)
               VALUES ($1,108000,108000,8500,99500,'Repainting of living room wall','partially_refunded',$2::date,$3::date)`, [l.rows[0].id, start, end]);
    }

    // Public listings for vacant units
    const vacant = units.filter((u) => !Object.values(leases).some((l) => l.unit.id === u.id));
    const listingIds = {};
    let i = 0;
    for (const un of vacant) {
      const status = un.prop === 'Golf Course Road Penthouse' ? 'draft' : un.no === 'Suite 612' ? 'paused' : 'published';
      const { rows } = await q(`INSERT INTO listings (unit_id, title, description, asking_rent, available_from, status, published_at, created_by, created_at)
                                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($7::timestamptz, now())) RETURNING id`,
        [un.id, `${un.prop} · ${un.no}`, `Bright, airy unit ${un.no} at ${un.prop}. Ready to move in, close to metro and daily essentials. Pets considered on request.`,
          un.rent, i % 3 === 0 ? today : daysFromNow(10 + i * 3), status, status === 'draft' ? null : rent.fmt(rent.addDays(rent.parseDate(today), -(i * 2 + 1))), un.broker]);
      await q(`INSERT INTO listing_history (listing_id, from_status, to_status, changed_by, note) VALUES ($1,NULL,$2,$3,'seeded')`, [rows[0].id, status, un.broker]);
      listingIds[`${un.prop}|${un.no}`] = { id: rows[0].id, un };
      i++;
    }

    // Prospect pipeline: Ishita approved → lease awaiting her signature + deposit (demo the activation flow)
    {
      const L = listingIds['Skyline Residences|B-405'];
      const start = monthStart(1);
      const app = await q(`INSERT INTO applications (listing_id, unit_id, applicant_id, status, monthly_income, occupants_count, move_in_date, lease_months, message, decided_by, decided_at, decision_note)
                           VALUES ($1,$2,$3,'approved',95000,1,$4,11,'Software engineer relocating from Delhi. Non-smoker, no pets.',$5,now() - interval '2 days','Strong income-to-rent ratio, references verified') RETURNING id`,
        [L.id, L.un.id, U.prospect, start, U.broker]);
      await q(`UPDATE units SET status = 'reserved' WHERE id = $1`, [L.un.id]);
      await q(`UPDATE listings SET status = 'paused' WHERE id = $1`, [L.id]);
      const end = rent.fmt(rent.addDays(rent.addMonths(rent.parseDate(start), 11), -1));
      const l = await q(`INSERT INTO leases (unit_id, tenant_id, application_id, start_date, end_date, monthly_rent, security_deposit, status, signature_status, esign_envelope_id, created_by)
                         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_signature','sent','sbx_env_demo_ishita',$8) RETURNING id`, [L.un.id, U.prospect, app.rows[0].id, start, end, L.un.rent, L.un.dep, U.broker]);
      await q(`INSERT INTO deposits (lease_id, amount) VALUES ($1,$2)`, [l.rows[0].id, L.un.dep]);
      await q(`INSERT INTO occupants (lease_id, full_name, relationship, is_primary) VALUES ($1,'Ishita Gupta','self',TRUE)`, [l.rows[0].id]);
      await q(`INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1,'lease.signature_requested','Please sign your lease','Your lease for Skyline Residences unit B-405 is ready for e-signature (sandbox, not legally binding). Pay the security deposit to complete onboarding.','/leases')`, [U.prospect]);
    }
    // Dev Patel: inquiry + visit + submitted application; Tanya: under review
    {
      const L = listingIds['Bandra Bay Apartments|502'];
      const inq = await q(`INSERT INTO inquiries (listing_id, prospect_id, message, status, response, responded_by, created_at) VALUES ($1,$2,'Is the society pet friendly? I have a small beagle.','responded','Yes, small pets are allowed with a refundable pet deposit.',$3, now() - interval '3 days') RETURNING id`, [L.id, U.prospect2, U.broker]);
      await q(`INSERT INTO site_visits (listing_id, prospect_id, inquiry_id, scheduled_at, status, notes) VALUES ($1,$2,$3,(CURRENT_DATE + 2) + time '05:30', 'confirmed','Meet at the lobby')`, [L.id, U.prospect2, inq.rows[0].id]);
      await q(`INSERT INTO applications (listing_id, unit_id, applicant_id, monthly_income, occupants_count, move_in_date, lease_months, message) VALUES ($1,$2,$3,240000,2,$4,11,'Couple, both working professionals.')`, [L.id, L.un.id, U.prospect2, daysFromNow(20)]);
      const L2 = listingIds['Koregaon Park Residency|C-24'];
      await q(`INSERT INTO inquiries (listing_id, prospect_id, message) VALUES ($1,$2,'Is covered parking available for two cars?')`, [L2.id, U.prospect3]);
      await q(`INSERT INTO applications (listing_id, unit_id, applicant_id, status, monthly_income, occupants_count, move_in_date, lease_months) VALUES ($1,$2,$3,'under_review',150000,3,$4,11)`, [L2.id, L2.un.id, U.prospect3, daysFromNow(25)]);
      await q(`INSERT INTO site_visits (listing_id, prospect_id, scheduled_at, status) VALUES ($1,$2,(CURRENT_DATE + 3) + time '08:30','requested')`, [L2.id, U.prospect3]);
      const L3 = listingIds['Whitefield Tech Park Studios|S-02'];
      await q(`INSERT INTO inquiries (listing_id, prospect_id, message) VALUES ($1,$2,'Are utilities included in the rent?')`, [L3.id, U.prospect]);
    }

    // Maintenance requests
    const M = [
      ['tenant', 'Kitchen sink leaking', 'Water leaking under the kitchen sink since yesterday; cabinet base getting damaged.', 'plumbing', 'high', 'in_progress', 'fm', 3500, null, 3],
      ['tenant', 'AC not cooling', 'Bedroom split AC blows warm air even on lowest setting.', 'hvac', 'medium', 'resolved', 'fm', 4500, 3800, 25],
      ['tenant2', 'Power socket sparking', 'Living room socket near TV sparks when plugging in.', 'electrical', 'urgent', 'assigned', 'fm2', 2000, null, 1],
      ['tenant3', 'Termite signs in wardrobe', 'Noticed mud tubes inside the bedroom wardrobe.', 'pest', 'medium', 'open', null, null, null, 2],
      ['tenant4', 'Washing machine drain blocked', 'Drain outlet blocked; water overflowing.', 'appliance', 'low', 'closed', 'fm2', 1500, 1200, 60],
      ['tenant5', 'Bathroom tiles cracked', 'Two floor tiles in the master bathroom are cracked.', 'structural', 'low', 'on_hold', 'fm', 6000, null, 12],
      ['tenant6', 'Conference room lights flickering', 'Tube lights in conference room B flicker constantly.', 'electrical', 'medium', 'resolved', 'fm2', 2500, 2100, 40],
      ['tenant7', 'Geyser not heating', 'Geyser trips the breaker after a few minutes.', 'electrical', 'high', 'closed', 'fm', 5000, 6200, 90],
      ['tenant8', 'Garden sprinklers broken', 'Two sprinkler heads in the lawn are broken.', 'general', 'low', 'open', null, null, null, 1],
    ];
    for (const [tKey, title, desc, cat, prio, status, fm, est, act, ago] of M) {
      const L = leases[tKey];
      const created = `now() - interval '${ago} days'`;
      const { rows } = await q(
        `INSERT INTO maintenance_requests (property_id, unit_id, lease_id, requested_by, assigned_to, title, description, category, priority, status, estimated_cost, actual_cost, resolved_at, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $10 IN ('resolved','closed') THEN ${created} + interval '2 days' END, ${created}, ${created}) RETURNING id`,
        [L.unit.pid, L.unit.id, L.id, U[tKey], fm ? U[fm] : null, title, desc, cat, prio, status, est, act]);
      await q(`INSERT INTO maintenance_updates (request_id, from_status, to_status, note, author_id, created_at) VALUES ($1,NULL,'open','Request created',$2, ${created})`, [rows[0].id, U[tKey]]);
      if (status !== 'open') await q(`INSERT INTO maintenance_updates (request_id, from_status, to_status, note, author_id) VALUES ($1,'open',$2,'Seeded status',$3)`, [rows[0].id, status, U[fm] || U.admin]);
    }
    // Owner-raised inspection request
    await q(`INSERT INTO maintenance_requests (property_id, requested_by, title, description, category, priority, status, estimated_cost) VALUES ($1,$2,'Annual fire safety inspection','Schedule the annual fire extinguisher and alarm inspection for the building.','general','medium','open',8000)`,
      [propIds[0].id, U.owner]);

    // Documents (synthetic PDFs written to local object storage)
    const pdf = (title) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj 4 0 obj<</Length 80>>stream\nBT /F1 18 Tf 72 720 Td (${title} - SYNTHETIC DEMO DOCUMENT) Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
    const addDoc = async (o) => {
      const buf = pdf(o.title);
      const s = await storage.put(buf, o.file);
      await q(`INSERT INTO documents (property_id, lease_id, uploaded_by, doc_type, file_name, storage_key, mime_type, size_bytes, checksum, visibility) VALUES ($1,$2,$3,$4,$5,$6,'application/pdf',$7,$8,$9)`,
        [o.propertyId || null, o.leaseId || null, o.by, o.type, o.file, s.key, s.size, s.checksum, o.visibility]);
    };
    await addDoc({ propertyId: propIds[0].id, by: U.owner, type: 'title_deed', file: 'Skyline-Title-Deed.pdf', title: 'Title Deed', visibility: 'private' });
    await addDoc({ propertyId: propIds[0].id, by: U.broker, type: 'floor_plan', file: 'Skyline-Floor-Plans.pdf', title: 'Floor Plans', visibility: 'public' });
    await addDoc({ propertyId: propIds[0].id, by: U.owner, type: 'inspection_report', file: 'Skyline-Society-Rules.pdf', title: 'Society Rules', visibility: 'lease_parties' });
    await addDoc({ leaseId: leases.tenant.id, by: U.broker, type: 'lease_contract', file: 'Lease-Agreement-A101.pdf', title: 'Lease Agreement A-101', visibility: 'lease_parties' });
    await addDoc({ leaseId: leases.tenant.id, by: U.tenant, type: 'id_proof', file: 'Tenant-ID-Proof.pdf', title: 'Tenant ID Proof', visibility: 'private' });
    await addDoc({ leaseId: leases.tenant2.id, by: U.broker, type: 'lease_contract', file: 'Lease-Agreement-903.pdf', title: 'Lease Agreement 903', visibility: 'lease_parties' });

    // Welcome notifications
    for (const key of ['owner', 'broker', 'tenant', 'fm', 'admin']) {
      await q(`INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1,'system.welcome','Welcome to PropertySphere','Your demo workspace is ready. Explore the dashboard to get started.','/dashboard')`, [U[key]]);
    }

    // Overdue marking with late fees (same rule as the scheduled job)
    const { rows: due } = await q(`SELECT * FROM rent_schedules WHERE status IN ('pending','partially_paid') AND due_date < $1`, [today]);
    for (const s of due) {
      if (rent.isOverdue(s, today, config.rentGraceDays)) {
        await q(`UPDATE rent_schedules SET status = 'overdue', late_fee = $2 WHERE id = $1`, [s.id, rent.lateFee(s.amount_due, config.lateFeePercent)]);
      }
    }
    await q(`INSERT INTO audit_logs (action, entity_type, details) VALUES ('system.seeded','system','{"note":"synthetic demo data"}')`);
    await q('COMMIT');
    log(`seeded ${USERS.length} users, ${PROPERTIES.length} properties, ${units.length} units, ${Object.keys(leases).length} active leases`);
  } catch (e) {
    await q('ROLLBACK');
    throw e;
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  seed().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { seed, PASSWORD, USERS };
