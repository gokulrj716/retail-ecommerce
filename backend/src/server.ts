import { ENV } from './config/env.ts';
import { createApp } from './app.ts';

const app = createApp();

app.listen(ENV.PORT, () => {
  console.log(`Zariya Marketplace API listening on http://localhost:${ENV.PORT}`);
});
