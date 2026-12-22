"use strict";
// Bundle the simulator and worker as one file for local, offline use. The
// original modules in docs/ remain the source of truth for both runtimes.
const fs = require("node:fs");
const path = require("node:path");
const here = path.join(__dirname, "docs");
const read = file => fs.readFileSync(path.join(here, file), "utf8");
const literal = value => JSON.stringify(value).replaceAll("<", "\\u003c");

function bundle(entry) {
  const modules = new Map();
  function visit(file) {
    if (modules.has(file)) return modules.get(file);
    const tag = "m" + modules.size;
    const record = {tag};
    modules.set(file, record);
    if (file.endsWith(".json")) {
      record.source = "const " + tag + " = " + literal(JSON.parse(read(file))) + ";";
      return record;
    }
    const names = new Set();
    const source = read(file)
      .replace(/^import (.+?) from "(.+?)"(?: with .*?)?;$/gm, (_, bindings, specifier) => {
        const name = path.posix.join(path.posix.dirname(file), specifier.split("?")[0]);
        return "const " + bindings + " = " + visit(name).tag + ";";
      })
      .replace(/^export \{(.+?)\};$/gm, (_, list) => {
        for (const key of list.split(",")) names.add(key.trim());
        return "";
      })
      .replace(/^export (function|const|class) (\w+)/gm, (_, type, name) => {
        names.add(name);
        return type + " " + name;
      });
    record.source = "const " + tag + " = (()=>{\n" + source + "\nreturn {" + [...names].join(",") + "};\n})();";
    // Put importers behind their dependencies.
    modules.delete(file);
    modules.set(file, record);
    return record;
  }
  visit(entry);
  return '"use strict";\n' + Array.from(modules.values(), x => x.source).join("\n");
}

const worker = bundle("dish-worker.mjs");
const main = bundle("dish.mjs").replace(/new URL\("\.\/dish-worker\.mjs[^"]*", import.meta.url\)/,
  () => 'URL.createObjectURL(new Blob([' + literal(worker) + '], {type:"text/javascript"}))');
if (main.includes("import.meta") || /^(import|export) /m.test(main)) throw new Error("Unbundled module.");
const html = read("index.html")
  .replace(/<link rel="stylesheet".+?>/, () => "<style>\n" + read("dish.css") + "</style>")
  .replace(/<script type="module".+?<\/script>/, () => '<script type="module">\n' + main + "\n</script>")
  .replace('class="brand" href="./"', 'class="brand" href="#"')
  .replace(/<nav aria-label="Project">[\s\S]*?<\/nav>/, '<span class="version">Offline · Passive stirring</span>');
fs.writeFileSync(process.argv[2] || "Evo-Dish-Continuous.html", html);
