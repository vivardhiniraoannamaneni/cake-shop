import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(express.json());

const PORT = 3000;

// Lazy-initialized Gemini client to prevent crash on startup if missing key
let aiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is not defined. Please add it in the Secrets panel in your AI Studio UI.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// Health Check API
app.get("/api/health", (req, res) => {
  res.json({ status: "healthy", time: new Date().toISOString() });
});

// WhatsApp reply generator API
app.post("/api/generate-reply", async (req, res) => {
  const {
    customerMessage,
    inquiryType = "general",
    language = "english",
    tone = "warm",
    upsellEnabled = false,
    fastDeliveryEnabled = false,
    customPromptContext = "",
  } = req.body;

  if (!customerMessage || typeof customerMessage !== "string" || !customerMessage.trim()) {
    return res.status(400).json({ error: "Customer message is required." });
  }

  try {
    const ai = getGeminiClient();

    let systemInstruction = `You are a professional, warm, and friendly AI WhatsApp Order Reply Assistant for a cake shop called "Sweet Blessings Bakery".
Your job is to generate a short, friendly, and highly professional WhatsApp reply for customers.

Our Cake Menu & Details:
- Chocolate Cake — ₹800/kg
- Black Forest — ₹900/kg
- Red Velvet — ₹1200/kg
- Butterscotch — ₹850/kg

Delivery Timings:
- Same-day delivery is available for standard cakes ordered before 6 PM.
- Custom cakes (e.g. customized designs, photo cakes, multi-tier orders) require at least 1 day advance booking.

Rules for generating the WhatsApp reply:
1. Keep the reply concise (aim for under 3-4 lines if possible, conversational and easy to read on mobile).
2. Sound extremely polite, warm, and helpful. Always greet the customer first.
3. Use a WhatsApp-style tone with appropriate spacing or paragraph breaks. Use bold words *like this* for formatting highlights (e.g., cake names, prices, timings, contact numbers, or delivery details).
4. Do not over-use emojis; use 2-3 warm and relevant emojis (e.g. 🍰, 🎂, ✨, 😊, 🚚) to make the chat inviting.
5. Emphasize standard delivery policies where relevant.
6. Always propose a helpful follow-up action or next step in the reply (e.g., asking to confirm their choice, or sharing delivery details and name).
7. Respond STRICTLY in the requested language. Translate all information (including names of cakes and delivery policies) naturally to match a professional bakery styling in that language. Use native translations of terms if that looks more polite.`;

    // Apply the language constraint
    if (language === "hindi") {
      systemInstruction += "\n8. Language: Hindi (write fully in Hindi Devanagari script, keeping the tone respectful, friendly and warm, using polite honorifics like 'जी' or respectful verbs).";
    } else if (language === "telugu") {
      systemInstruction += "\n8. Language: Telugu (write fully in Telugu native script, maintaining a polite, elegant and highly welcoming greeting and conversational flow).";
    } else {
      systemInstruction += "\n8. Language: English (fluent, polished, inviting, and friendly).";
    }

    // Apply the tone constraint
    if (tone === "luxury") {
      systemInstruction += "\n9. Bakery Tone: Luxury & Premium. Represent ourselves as an elite artisan patisserie. Use elegant, high-end vocabulary (e.g., 'delighted to assist', 'exquisite culinary creations', 'handcrafted delicacies', 'delighted to enhance your grand celebrations') and maintain a very refined, flawless level of customer engagement.";
    } else {
      systemInstruction += "\n9. Bakery Tone: Warm & Friendly. Approachable, polite, local favorite feel, sweet, and lively neighborhood baker tone.";
    }

    // Apply the upselling constraint
    if (upsellEnabled) {
      systemInstruction += "\n10. Upselling Strategy: Softly and naturally suggest adding a premium touch, e.g., introducing handcrafted celebratory cake toppers, artisanal birthday plaques, a bouquet of fresh flowers, magic sparklers/candles, or upgrading to a slightly larger size (like 1.5kg or adding six custom-matched celebration cupcakes) to elevate their special day.";
    }

    // Apply fast delivery constraint
    if (fastDeliveryEnabled) {
      systemInstruction += "\n11. Fast Delivery Suggestion: Stress that if they place/finalize their order details in the next 30 minutes, we can speed up our kitchen queue to secure an express delivery slot! Warmly remind them that daily same-day slots fill up quickly.";
    }

    if (customPromptContext && customPromptContext.trim()) {
      systemInstruction += `\n12. Extra customer context or specific instructions to satisfy: ${customPromptContext}`;
    }

    systemInstruction += "\n\nCRITICAL: Return ONLY the exact, complete WhatsApp message content. Do NOT wrap it in extra quotes, do NOT write notes like 'Here is your response:', or introduction blocks. Return exactly what the merchant should copy and paste. Use standard WhatsApp asterisks bold formatting (e.g., *Chocolate Cake*).";

    const promptText = `Generate a WhatsApp response to this customer message:
"${customerMessage}"

Inquiry Type categorized: ${inquiryType}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: promptText,
      config: {
        systemInstruction,
        temperature: 0.7,
      },
    });

    const reply = response.text || "";
    res.json({ reply: reply.trim() });
  } catch (error: any) {
    console.error("Error generating reply in backend:", error.message || error);
    res.status(500).json({ error: error.message || "An error occurred while generating the WhatsApp reply. Please ensure your Gemini API key is configured correctly." });
  }
});

// Vite Integration and Static Asset Serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    // Development mode with Vite middleware
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Server integrated with Vite in development mode.");
  } else {
    // Production mode
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Server serving production static files from dist.");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Express server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
});
