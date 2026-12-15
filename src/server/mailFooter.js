import { COMPANY } from "../lib/lrFields.js";

// The end of every email: thank you, company lines, and a tiny black truck on a line (packages go in, it drives off).
// Keep it minimal: the owner found a colourful one distracting.
// The truck is a GIF inside the email (cid), because mail programs run no CSS / JS animation and many block pictures
// from the web. The picture is 1600 wide and the box around it cuts it at the email's own width, so the line always fills
// the page and the truck stays small. Classic Outlook on Windows can't cut a picture, so it gets no truck (if !mso).
const CID = "truck@siddheshwer";
const lines = [COMPANY.name, COMPANY.address, COMPANY.gstin && `GSTIN: ${COMPANY.gstin}`].filter(Boolean);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export const footerText = `Thank you & best regards,\n${lines.join("\n")}`;
export const footerHtml = `<p style="margin:22px 0 14px">Thank you &amp; best regards,<br><b>${esc(lines[0])}</b><br>${lines.slice(1).map(esc).join("<br>")}</p>
<!--[if !mso]><!--><div style="overflow:hidden;width:100%;height:32px"><img src="cid:${CID}" width="1600" height="32" alt="" style="display:block;width:1600px;max-width:none;height:32px;border:0"></div><!--<![endif]-->`;

// Add to the email's attachments wherever footerHtml is used.
export const truckPicture = async () => ({
  filename: "truck.gif",
  content: Buffer.from((await import("./truckGif.js")).default, "base64"),
  contentType: "image/gif",
  contentDisposition: "inline",
  cid: CID,
});
