// Return NUMERIC as JS numbers (amounts are bounded to 2dp/12 digits) and DATE as 'YYYY-MM-DD' strings.
const { types } = require('pg');
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
types.setTypeParser(1082, (v) => v);
