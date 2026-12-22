// Makes user_guide.pdf from the slides rendered by Quarto (slides/gfet_curation.html, in reveal.js's print mode), one
// page per slide.
//
// From the root of the repository:
//   (cd slides && quarto render gfet_curation.qmd)
//   electron/node_modules/.bin/electron slides/pdf.js [output PDF, default user_guide.pdf]
const {app, BrowserWindow} = require("electron");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const HTML = path.join(__dirname, "gfet_curation.html");
const arg = process.argv.slice(2).find(a => !a.startsWith("-") && path.resolve(a) !== __filename);
const OUT = path.resolve(arg || path.join(ROOT, "user_guide.pdf"));

app.whenReady().then(async () => {
  try {
    if (!fs.existsSync(HTML)) throw new Error(`${HTML} not found: run quarto render gfet_curation.qmd in slides first`);
    const win = new BrowserWindow({show: false, width: 1400, height: 900});
    await win.loadURL("file://" + HTML + "?print-pdf");
    // reveal.js lays out the slides for printing after the load
    await new Promise(r => setTimeout(r, 4000));
    // Links kept in the PDF: those to the web, and those to a slide (#/id for reveal.js, made #id, a link inside the
    // PDF). The others (line numbers of the code, reveal.js buttons) would be links to this local HTML file, with the
    // path of the computer it was made on: removed.
    await win.webContents.executeJavaScript(`document.querySelectorAll("a[href]").forEach(a => {
      const h = a.getAttribute("href");
      if (h.startsWith("#/") && document.getElementById(h.slice(2))) a.setAttribute("href", "#" + h.slice(2));
      else if (!/^https?:/.test(h)) a.removeAttribute("href"); })`);
    // the size reveal.js gives a page in print mode, for slides of 1400 × 900 (the slides' settings)
    const pdf = await win.webContents.printToPDF({pageSize: {width: 1155.12 / 72, height: 743.04 / 72},
      printBackground: true, margins: {marginType: "none"}, preferCSSPageSize: true});
    fs.writeFileSync(OUT, pdf);
    console.log(path.relative(ROOT, OUT) || OUT);
  } catch (e) {
    console.error("PDF not made:", e.message);
    process.exitCode = 1;
  }
  app.quit();
});
