const { createApp } = require("./src/app");
const { loadConfig } = require("./src/config");

async function start() {
  const config = loadConfig();
  const app = createApp({ config });

  app.listen(config.port, "0.0.0.0", () => {
    console.log(`OCR history dashboard listening on port ${config.port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  start,
};
