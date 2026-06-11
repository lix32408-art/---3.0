import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import fs from "fs";

const data = new Uint8Array(fs.readFileSync(process.argv[2]));
const doc = await getDocument({ data, disableFontFace: true }).promise;

let fullText = "";
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i);
  const tc = await page.getTextContent();
  fullText += tc.items.map((item) => item.str).join("") + "\n";
}
process.stdout.write(fullText);
