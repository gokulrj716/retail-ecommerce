import { getDb } from './client.ts';
import { seedDatabase } from './seed.ts';

getDb();
seedDatabase();
console.log('Database initialized and seeded successfully.');
