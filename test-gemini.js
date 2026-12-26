
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

// Step 1: API Key নেওয়া
const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  console.log("GEMINI_API_KEY not found!");
  process.exit(1);
}

// Step 2: AI তৈরি করা
const ai = new GoogleGenAI({ apiKey });

// Step 3: Gemini Test
async function testGemini() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log(`Attempt ${attempt}...`);

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: "Say Hello! Gemini API is working.",
      });

      console.log("Gemini API Connected Successfully!");
      console.log("AI Response:", response.text);

      return;

    } catch (error) {
      console.log("Gemini API Error:", error.message);

      if (attempt < 3) {
        console.log("Retrying after 5 seconds...");
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
  }

  console.log("Gemini API test failed after 3 attempts.");
}

// Step 4: Function চালানো
testGemini();
