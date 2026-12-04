import { handleImage } from "./routes/image.js";
import { handleChat } from "./routes/chat.js";
import { handleGemini } from "./routes/gemini.js";
import { handlePdf } from "./routes/pdf.js";
import { handleOfflineHtml } from "./routes/html.js";
import { handleRender } from "./routes/render.js";
import { handleGeminiVideo } from "./routes/geminiVideo.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    /*
     * =========================================
     * POST /gemini-video
     * Forward Telegram video analysis through US Vercel proxy (Bearer RENDER_TOKEN)
     * =========================================
     */

    if (url.pathname === "/gemini-video") {
      return handleGeminiVideo(request, env);
    }

    /*
     * =========================================
     * POST /render
     * Render custom turns / transcripts (Bearer RENDER_TOKEN)
     * =========================================
     */

    if (url.pathname === "/render") {
      return handleRender(request, url, env);
    }

    /*
     * =========================================
     * GET /image?url=...
     * Proxy conversation images
     * =========================================
     */

    if (url.pathname === "/image") {
      return handleImage(url);
    }
    /*
     * =========================================
     * GET /pdf/{id}
     * Generate PDF from stored chat
     * =========================================
     */

    if (url.pathname.startsWith("/pdf/")) {
      return handlePdf(url, env, request);
    }

    /*
     * =========================================
     * GET /html/{id}
     * Download standalone offline HTML file
     * =========================================
     */

    if (url.pathname.startsWith("/html/")) {
      return handleOfflineHtml(url, env);
    }

    /*
     * =========================================
     * GET /chat/{id}
     * =========================================
     */

    if (url.pathname.startsWith("/chat/")) {
      return handleChat(url, env);
    }

    /*
     * =========================================
     * GET /?url=...
     * =========================================
     */

    return handleGemini(url, env);
  },
};
