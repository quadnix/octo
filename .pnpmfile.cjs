const { resolve } = require('path');

const checkoutHooks = [process.env.OCTO_BACKEND_PATH]
  .filter((checkout) => checkout !== undefined)
  // eslint-disable-next-line spellcheck/spell-checker
  .map((checkout) => require(resolve(__dirname, checkout, 'scripts/setup/pnpmfile.cjs')).hooks);

module.exports = {
  hooks: {
    readPackage: (packageJson) => checkoutHooks.reduce((read, hooks) => hooks.readPackage(read), packageJson),
  },
};
