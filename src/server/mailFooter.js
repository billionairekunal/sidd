import { COMPANY } from "../lib/lrFields.js";

// The end of every email: thank you, company lines, and the small truck driving left to right.
// The truck is a GIF inside the email (cid), because mail programs run no CSS / JS animation and many block pictures
// from the web. Classic Outlook on Windows shows its first frame only: the truck standing on the road.
const CID = "truck@siddheshwer";
const lines = [COMPANY.name, COMPANY.address, COMPANY.gstin && `GSTIN: ${COMPANY.gstin}`].filter(Boolean);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export const footerText = `Thank you & best regards,\n${lines.join("\n")}`;
export const footerHtml = `<p style="margin:22px 0 14px">Thank you &amp; best regards,<br><b>${esc(lines[0])}</b><br>${lines.slice(1).map(esc).join("<br>")}</p>
<img src="cid:${CID}" width="560" alt="Siddheshwer Transport" style="display:block;width:100%;max-width:560px;height:auto;border:0">`;

// Add to the email's attachments wherever footerHtml is used.
export const truckPicture = async () => ({
  filename: "truck.gif",
  content: Buffer.from((await import("./truckGif.js")).default, "base64"),
  contentType: "image/gif",
  contentDisposition: "inline",
  cid: CID,
});
