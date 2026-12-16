const mongoose = require('mongoose');
const config = require('../src/config');
const app = require('../src/app');
app.set('trust proxy', 1);

let ready;
module.exports = async (req, res) => {
  if (!ready) ready = mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  await ready;
  return app(req, res);
};