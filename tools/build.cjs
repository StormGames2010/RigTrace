// Inline the checked-in assets for the portable release. No network or packages.
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root,file),"utf8");
const html = read("index.html")
  .replace('<link rel="stylesheet" href="src/style.css">',()=>"<style>\n"+read("src/style.css")+"\n</style>")
  .replace(/<script src="(src\/\w+\.js)"><\/script>/g,(_,src)=>"<script>\n"+read(src)+"\n</script>");
if (html.includes('src="src/') || html.includes('href="src/')) throw Error("Incomplete bundle");
fs.mkdirSync(path.join(root,"dist"),{recursive:true});
fs.writeFileSync(path.join(root,"dist","RigTrace.html"),html);
