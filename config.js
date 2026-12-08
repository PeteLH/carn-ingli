/* Where the site keeps its things. */
window.CARN_CONFIG = Object.assign({
  owner: "PeteLH",
  site: "carn-ingli",        /* this repo: the page, plus admin.json (date, year names) */
  data: "carn-ingli-data",   /* public data repo: posts, photos, locked sign-in keys */
  api: "https://api.github.com",
  raw: "https://raw.githubusercontent.com",
  first: 2014,
  version: "1.19.1"
}, window.CARN_CONFIG || {});
