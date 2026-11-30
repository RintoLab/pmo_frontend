module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === 'tidewave' && pkg.version === '0.8.1') {
        // Its source tools need the TypeScript 5 compiler API, not the app's TS 7.
        delete pkg.peerDependencies?.typescript
        pkg.dependencies = { ...pkg.dependencies, typescript: '5.9.3' }
      }
      return pkg
    },
  },
}
