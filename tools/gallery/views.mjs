import { readdirSync } from "node:fs";

export function referenceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && !f.name.startsWith(".") && /\.(png|jpe?g|webp)$/i.test(f.name))
    .map((f) => f.name)
    .sort();
}

// Pi can only upload supplied attachments. Preserve the caller's order and
// omissions, including the original experiment's extensionless PNG names.
export function referenceArgs(files, { views, textureViews }) {
  function path(input) {
    const name = input.replace(/^@?refs\//, "");
    const legacy = name.trim().toLowerCase();
    const file = files.includes(name) ? name : files.find((f) => f === legacy || f === legacy + ".png");
    if (!file) throw Error("Choose an attached image from " + JSON.stringify(files));
    return "refs/" + file;
  }
  const args = ["--views", ...views.map(path)];
  if (textureViews) args.push("--texture-views", ...textureViews.map(path));
  return args;
}
