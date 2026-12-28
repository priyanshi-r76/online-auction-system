const { createApp } = require('./app');
createApp().then(app => app.listen(3000, () => console.log('API running on http://localhost:3000')))
  .catch(err => { console.error(err.message); process.exit(1); });
