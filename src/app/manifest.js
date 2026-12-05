// Lets phones install the site as an app (Android "Install app", iPhone "Add to Home Screen").
export default function manifest() {
  return {
    name: "Siddheshwer Transport",
    short_name: "Siddheshwer",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#000000",
    // Puts the app in Android's share list: a PhonePe / GPay screenshot opens Add Expense (public/sw.js).
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url", files: [{ name: "proof", accept: ["image/*"] }] },
    },
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
