module.exports = {
  useOidcTokenProvider: true,
  appname: "generator-dzangolab-azure",
  buildCommand: () => null,
  publishCommand: ({ isYarn, tag, defaultCommand, dir }) => {
    return `npm publish --access public --tag ${tag}`;
  },
};
