// The web build is served from /trainload on GitHub Pages. Only the web
// gets that prefix: in the iPhone build it put the assets inside a folder
// named like the app's own binary, and the build failed.
const web = process.argv.some((a) => a === "web" || a === "--web");

module.exports = ({ config }) =>
  web
    ? {
        ...config,
        experiments: { ...config.experiments, baseUrl: "/trainload" },
      }
    : config;
