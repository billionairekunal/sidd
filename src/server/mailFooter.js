import { COMPANY } from "../lib/lrFields.js";

// The end of every email: thank you, company lines, and a tiny black truck on a line (packages go in, it drives off).
// Keep it minimal: the owner found a colourful one distracting.
// The truck is a GIF inside the email (cid), because mail programs run no CSS / JS animation and many block pictures
// from the web. Classic Outlook on Windows shows its first frame only: the truck standing on the line.
const CID = "truck@siddheshwer";
const lines = [COMPANY.name, COMPANY.address, COMPANY.gstin && `GSTIN: ${COMPANY.gstin}`].filter(Boolean);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export const footerText = `Thank you & best regards,\n${lines.join("\n")}`;
export const footerHtml = `<p style="margin:22px 0 14px">Thank you &amp; best regards,<br><b>${esc(lines[0])}</b><br>${lines.slice(1).map(esc).join("<br>")}</p>
<img src="cid:${CID}" width="260" alt="Siddheshwer Transport" style="display:block;width:260px;max-width:100%;height:auto;border:0">`;

// Add to the email's attachments wherever footerHtml is used.
export const truckPicture = async () => ({
  filename: "truck.gif",
  content: Buffer.from((await import("./truckGif.js")).default, "base64"),
  contentType: "image/gif",
  contentDisposition: "inline",
  cid: CID,
});
