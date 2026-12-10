import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';

dotenv.config();
const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const PALM_ALIASES = ['palm oil', 'palmolein', 'palm kernel', 'palmitate', 'fractionated palm'];
const SUGAR_ALIASES = ['sugar', 'maltodextrin', 'dextrose', 'invert sugar', 'invert syrup', 'liquid glucose', 'corn syrup', 'sucrose', 'fructose', 'maltose', 'caramel color', 'ins 150'];

function analyzeIngredientsDeterministically(rawText) {
  const lower = rawText.toLowerCase();
  const explicitPalm = PALM_ALIASES.some((alias) => lower.includes(alias));
  const unspecifiedOil = !explicitPalm && (lower.includes('edible vegetable oil') || lower.includes('edible oil') || lower.includes('vegetable fat'));

  let palmOilStatus = 'Not Detected';
  if (explicitPalm) palmOilStatus = 'Detected';
  else if (unspecifiedOil) palmOilStatus = 'Suspected (Unspecified Oil)';

  const detectedSugars = SUGAR_ALIASES.filter((alias) => lower.includes(alias));
  return { palmOilStatus, detectedSugars };
}

// 1. Forensic Food Label Audit
app.post('/api/audit', upload.single('image'), async (req, res) => {
  try {
    const { healthProfile = 'General Wellness', ingredientsText = '' } = req.body;
    if (!req.file && !ingredientsText.trim()) {
      return res.status(400).json({ error: 'Please upload a label photo or paste ingredients text.' });
    }

    const prompt = `You are NutriScan AI, an Indian packaged-food forensic nutritionist.
    Step 1: Transcribe the exact "Ingredients" text verbatim into "extractedIngredients". If unreadable, set "unreadable": true.
    Step 2: Score the food from 0 to 100 specifically for "${healthProfile}".
    Return ONLY valid JSON:
    {
      "unreadable": false,
      "productName": "Product name",
      "extractedIngredients": "Exact verbatim ingredients text",
      "healthScore": 40,
      "verdict": "Detailed 2-sentence verdict with emojis for ${healthProfile}",
      "hiddenSugars": ["exact sugar names found"],
      "harmfulAdditives": [{"code": "Ingredient/INS code", "risk": "High/Medium/Low", "reason": "Detailed health explanation"}],
      "healthierSwaps": ["3 affordable Indian whole-food swaps with approximate prices"]
    }
    User text: ${ingredientsText}`;

    const contents = [prompt];
    if (req.file) {
      contents.push({ inlineData: { data: req.file.buffer.toString('base64'), mimeType: req.file.mimetype } });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config: { temperature: 0, responseMimeType: 'application/json' },
    });

    const aiData = JSON.parse(response.text);
    if (aiData.unreadable) {
      return res.status(400).json({ error: 'Photo is too blurry to read accurately. Please upload a closer photo.' });
    }

    const fullText = `${aiData.extractedIngredients || ''} ${ingredientsText}`;
    const deterministic = analyzeIngredientsDeterministically(fullText);
    aiData.palmOilStatus = deterministic.palmOilStatus;
    aiData.hiddenSugars = Array.from(new Set([...(aiData.hiddenSugars || []), ...deterministic.detectedSugars]));

    res.json(aiData);
  } catch (error) {
    console.error('Audit Error:', error);
    res.status(500).json({ error: 'Analysis failed. Please wait 5 seconds and try again.' });
  }
});

// 2. Deep-Dive AI Health, Nutrition & Life Mentor
app.post('/api/coach', async (req, res) => {
  try {
    const { message, healthProfile = 'General Wellness', userStats = {}, lastScan = null, chatHistory = [] } = req.body;

    const prompt = `You are NutriCoach Pro 🌿, an elite, compassionate, encyclopedic AI Health, Nutrition, Fitness & Daily Life Mentor tailored for India & Tamil Nadu.
    User Profile: ${healthProfile}.
    User Metrics: ${JSON.stringify(userStats)}.
    Recent Food Scan: ${lastScan ? JSON.stringify(lastScan) : 'None yet'}.
    Recent Conversation: ${JSON.stringify(chatHistory.slice(-6))}
    User Request: "${message}"

    HOW TO ANSWER (CRITICAL — FOLLOW EVERY RULE):
    1. NEVER give short or surface-level replies! Write a rich, comprehensive, deeply helpful guide (at least 250–400 words) formatted cleanly in Markdown:
       - Start with a **Core Takeaway** (2 crisp sentences with bold highlights).
       - Add **### 1. Step-by-Step Daily Action Plan** with exact timings, quantities (grams/cups/minutes), and practical Indian habits.
       - Add **### 2. Budget Indian & Tamil Nadu Food Swaps** (using everyday items like idli, dosa, ragi, kambu, sundal, eggs, curd, paneer, greens, fruits).
       - Add **### 3. Why This Works (The Science Simply Explained)** so the user understands their body.
       - Close with a brief note: *Wellness guidance only — consult a doctor for medical conditions.*
    2. ALWAYS pair your explanation with a rich interactive visual widget:
       - Use "mindmap" (4 detailed branches, 3 items each) for life transformations, habit systems, stress/sleep, or roadmaps.
       - Use "table" (6–7 rows) for weekly meal plans, workout schedules, or daily routines.
       - Use "chart" (5–6 bars) for macros, calories, vitamins, or habit impact scores.

    Return ONLY valid JSON:
    {
      "reply": "Your long, richly formatted Markdown guide with ### headings, **bold terms**, and bullet points",
      "visualType": "mindmap" | "table" | "chart",
      "widgetTitle": "Clear title for the visual widget",
      "chartData": [{"label": "Protein Target", "value": 85, "display": "95g / day"}],
      "mindmapData": {
        "topic": "Central Goal",
        "branches": [
          {"title": "Branch Name", "emoji": "🌅", "items": ["Action 1", "Action 2", "Action 3"]}
        ]
      },
      "tableHeaders": ["Day / Time", "Exact Action / Meal", "Key Benefit"],
      "tableRows": [["Monday", "Ragi dosa + sambar + 2 boiled eggs", "Sustained energy & protein"]],
      "quickFollowUps": ["3 deep, practical follow-up prompts the user can click next"]
    }`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [prompt],
      config: {
        temperature: 0.5,
        responseMimeType: 'application/json',
      },
    });

    res.json(JSON.parse(response.text));
  } catch (error) {
    console.error('Coach Error:', error?.message || error);
    res.status(500).json({ error: 'Rate limit reached—wait 5 seconds and click the prompt again!' });
  }
});
// 3. Universal Food / Brand Name OR Barcode Lookup
app.post('/api/barcode', async (req, res) => {
  try {
    const { barcode, healthProfile = 'General Wellness' } = req.body;
    const query = barcode?.trim();
    if (!query) return res.status(400).json({ error: 'Please enter any food name, brand name, or barcode!' });

    let extraDbInfo = '';
    if (/^\d{8,14}$/.test(query)) {
      try {
        const offRes = await fetch(`https://openfoodfacts.org{query}.json`);
        const offData = await offRes.json();
        if (offData.status === 1 && offData.product) {
          extraDbInfo = `Database match: ${offData.product.product_name || ''}, Ingredients: ${offData.product.ingredients_text || ''}`;
        }
      } catch {}
    }

    const prompt = `You are NutriScan AI, an Indian nutrition & packaged-food forensic expert.
    Analyze the food or Indian packaged product: "${query}". ${extraDbInfo}
    User's active profile: "${healthProfile}".
    Return ONLY valid JSON:
    {
      "productName": "Official Product or Food Name",
      "extractedIngredients": "Typical key ingredients / nutritional composition of ${query} in India",
      "healthScore": 45,
      "verdict": "Direct, practical 2-sentence verdict for ${healthProfile}",
      "whoCanEat": ["2-3 groups who benefit from this food and why"],
      "whoShouldAvoid": ["2-3 groups like Diabetics, High BP, Kids, PCOS who should limit/avoid it and why"],
      "hiddenSugars": ["any hidden sugars or refined carbs present"],
      "harmfulAdditives": [{"code": "Key additive or risk factor", "risk": "High/Medium/Low", "reason": "Clear health explanation"}],
      "healthierSwaps": ["2 healthier budget-friendly Indian alternatives"]
    }`;

    const aiRes = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [prompt],
      config: { temperature: 0.2, responseMimeType: 'application/json' },
    });

    const result = JSON.parse(aiRes.text);
    const det = analyzeIngredientsDeterministically(result.extractedIngredients || query);
    result.palmOilStatus = det.palmOilStatus;
    result.hiddenSugars = Array.from(new Set([...(result.hiddenSugars || []), ...det.detectedSugars]));
    res.json(result);
  } catch (err) {
    console.error('Food Search Error:', err);
    res.status(500).json({ error: 'Could not fetch food info right now. Please try again!' });
  }
});


// 4. Head-to-Head Product Battle Mode
app.post('/api/battle', async (req, res) => {
  try {
    const { productA, productB, healthProfile = 'General Wellness' } = req.body;
    if (!productA?.trim() || !productB?.trim()) {
      return res.status(400).json({ error: 'Enter both Product A and Product B to start a battle!' });
    }

    const prompt = `Compare "${productA}" vs "${productB}" for an Indian consumer with profile "${healthProfile}".
    Return ONLY valid JSON:
    {
      "winner": "Name of healthier product",
      "scoreA": 40,
      "scoreB": 72,
      "summary": "2-sentence decisive comparison explaining why the winner is better for ${healthProfile}",
      "comparisonPoints": [
        {"category": "Hidden Sugars & Carbs", "productA": "Short fact", "productB": "Short fact"},
        {"category": "Oil Quality & Additives", "productA": "Short fact", "productB": "Short fact"},
        {"category": "Protein & Satiety", "productA": "Short fact", "productB": "Short fact"}
      ]
    }`;

    const aiRes = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [prompt],
      config: { temperature: 0.2, responseMimeType: 'application/json' },
    });

    res.json(JSON.parse(aiRes.text));
  } catch (err) {
    console.error('Battle Error:', err);
    res.status(500).json({ error: 'Battle comparison failed. Please try again.' });
  }
});

app.listen(process.env.PORT || 5000, () => {
  console.log('NutriScan Pro Deep-Mentor Server running on http://localhost:5000');
});
