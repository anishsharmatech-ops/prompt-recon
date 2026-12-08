import { createApp } from './app';
import { config } from './config';

const app = createApp(config);

app.listen(config.port, () => {
  console.log(`rate-api listening on :${config.port}`);
});
