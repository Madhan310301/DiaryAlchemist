const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const https = require('https');
const path = require('path');
const dns = require('dns');

// Programmatically set Google & Cloudflare DNS to resolve MongoDB Atlas SRV connection records (bypassing local ISP block)
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
  console.log('🌐 [DNS Setup] Custom public DNS servers configured for reliable Atlas SRV resolution.');
} catch (e) {
  console.warn('⚠️ [DNS Setup] Could not configure custom DNS servers:', e.message);
}

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8000;
const MONGODB_URI = process.env.MONGODB_URI;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID;

// ─────────────────────────────────────────────────────────────────
// 1. Security & Middleware Configurations
// ─────────────────────────────────────────────────────────────────

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Configure Helmet to allow Firebase and Google Font CDNs
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://www.gstatic.com",
          "https://apis.google.com",
          "https://accounts.google.com",
        ],
        connectSrc: [
          "'self'",
          "https://identitytoolkit.googleapis.com",
          "https://securetoken.googleapis.com",
          "https://securetoken.google.com",
          "https://generativelanguage.googleapis.com",
          "https://www.googleapis.com",
          "https://www.gstatic.com",
          "https://apis.google.com",
          "https://accounts.google.com",
          "https://oauth2.googleapis.com",
          "wss://*",
        ],
        imgSrc: [
          "'self'",
          "data:",
          "https://lh3.googleusercontent.com",
          "https://www.gstatic.com",
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://fonts.googleapis.com",
        ],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        frameSrc: [
          "https://accounts.google.com",
          "https://gen-lang-client-0299103693.firebaseapp.com",
        ],
        frameAncestors: ["'none'"],
      },
    },
  })
);

// ─────────────────────────────────────────────────────────────────
// 2. Database Connection & Schemas
// ─────────────────────────────────────────────────────────────────

mongoose.set('bufferCommands', true);

mongoose
  .connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 5000
  })
  .then(() => console.log('🌿 [Database] MongoDB Atlas connected successfully.'))
  .catch((err) => console.error('❌ [Database] Connection failed:', err));

const crypto = require('crypto');

const UserSchema = new mongoose.Schema({
  firebaseUid: { type: String, sparse: true, unique: true },
  email: { type: String },
  username: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
  token: { type: String, unique: true, sparse: true },
  name: { type: String },
  createdAt: { type: Date, default: Date.now },
  securitySalt: { type: String, default: '' },
  verificationHash: { type: String, default: '' },
  hasPasscode: { type: Boolean, default: false },
  geminiApiKey: { type: String, default: '' },
});
const User = mongoose.model('User', UserSchema);

const EntrySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  id: { type: String, required: true }, // Client-side UUID
  date: { type: Date, required: true },
  iv: { type: String, default: '' },
  ciphertext: { type: String, default: '' },
  salt: { type: String, default: '' },
  rawInput: { type: String, default: '' },
  expandedText: { type: String, default: '' },
  tone: { type: String, default: 'reflective' },
  mood: { type: Number, default: 3 },
  inputType: { type: String, default: 'text' },
  metaIndex: {
    mood: { type: Number },
    tags: [{ type: String }],
    valence: { type: Number },
    arousal: { type: Number },
    primaryEmotion: { type: String },
    people: [{ type: String }],
    places: [{ type: String }],
    goals: [{ type: String }],
  },
  updatedAt: { type: Date, default: Date.now },
});
EntrySchema.index({ userId: 1, date: -1 });
EntrySchema.index({ userId: 1, id: 1 }, { unique: true });
const Entry = mongoose.model('Entry', EntrySchema);

const MemorySummarySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  entity: { type: String, required: true },
  iv: { type: String, required: true },
  ciphertext: { type: String, required: true },
  updatedAt: { type: Date, default: Date.now },
});
MemorySummarySchema.index({ userId: 1, entity: 1 }, { unique: true });
const MemorySummary = mongoose.model('MemorySummary', MemorySummarySchema);

// ─────────────────────────────────────────────────────────────────
// 3. Local Token Authentication Middleware
// ─────────────────────────────────────────────────────────────────

/** Express Middleware to secure routes using Local Token Verification. */
async function verifyLocalToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized — Missing Authorization Token' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const dbUser = await User.findOne({ token: token });
    if (!dbUser) {
      return res.status(401).json({ error: 'Unauthorized — Invalid Token' });
    }

    req.user = dbUser;
    next();
  } catch (err) {
    console.error('❌ [Auth Middleware] Verification Failed:', err.message);
    return res.status(401).json({ error: `Unauthorized — Token verification failed: ${err.message}` });
  }
}

// ─────────────────────────────────────────────────────────────────
// 4. Scoped REST API Endpoints
// ─────────────────────────────────────────────────────────────────

// POST: Register or Login by Username
app.post('/api/auth/register', async (req, res) => {
  const { username } = req.body;
  if (!username || typeof username !== 'string' || !username.trim()) {
    return res.status(400).json({ error: 'Username is required' });
  }

  const normalizedUsername = username.trim().toLowerCase();

  try {
    let dbUser = await User.findOne({ username: normalizedUsername });
    if (!dbUser) {
      // Create new user with a secure random token
      const secureToken = crypto.randomBytes(32).toString('hex');
      dbUser = new User({
        username: normalizedUsername,
        name: username.trim(),
        token: secureToken,
      });
      await dbUser.save();
      console.log(`👤 [User Register] New profile created for username: ${normalizedUsername}`);
    }

    res.json({
      success: true,
      token: dbUser.token,
      user: {
        username: dbUser.username,
        name: dbUser.name,
        hasPasscode: dbUser.hasPasscode,
        securitySalt: dbUser.securitySalt,
        verificationHash: dbUser.verificationHash,
        geminiApiKey: dbUser.geminiApiKey,
      }
    });
  } catch (err) {
    console.error('[API POST /auth/register] Error:', err);
    res.status(500).json({ error: 'Failed to authenticate user' });
  }
});

// Profile Verification Ping
app.get('/api/auth/verify', verifyLocalToken, (req, res) => {
  res.json({
    success: true,
    username: req.user.username || '',
    name: req.user.name,
    hasPasscode: req.user.hasPasscode,
    securitySalt: req.user.securitySalt,
    verificationHash: req.user.verificationHash,
    geminiApiKey: req.user.geminiApiKey,
  });
});

// GET: Scoped Chronological Entries
app.get('/api/entries', verifyLocalToken, async (req, res) => {
  try {
    const entries = await Entry.find({ userId: req.user._id }).sort({ date: -1 });
    res.json(entries);
  } catch (err) {
    console.error('[API GET /entries] Error:', err);
    res.status(500).json({ error: 'Failed to fetch entries' });
  }
});

// POST: Save or Update Entry
app.post('/api/entries', verifyLocalToken, async (req, res) => {
  const { id, date, iv, ciphertext, salt, rawInput, expandedText, tone, mood, inputType, metaIndex } = req.body;
  if (!id || !date) {
    return res.status(400).json({ error: 'Missing required entry fields (id or date)' });
  }
  if (!ciphertext && !expandedText) {
    return res.status(400).json({ error: 'Missing entry body (ciphertext or expandedText required)' });
  }

  try {
    // Perform an upsert (update if exists, insert if new) based on client UUID
    const updatedEntry = await Entry.findOneAndUpdate(
      { userId: req.user._id, id: id },
      {
        userId: req.user._id,
        id,
        date: new Date(date),
        iv: iv || '',
        ciphertext: ciphertext || '',
        salt: salt || '',
        rawInput: rawInput || '',
        expandedText: expandedText || '',
        tone: tone || 'reflective',
        mood: mood ?? 3,
        inputType: inputType || 'text',
        metaIndex: metaIndex || {},
        updatedAt: new Date(),
      },
      { upsert: true, new: true }
    );
    res.json({ success: true, entry: updatedEntry });
  } catch (err) {
    console.error('[API POST /entries] Error:', err);
    res.status(500).json({ error: 'Failed to save entry' });
  }
});

// DELETE: Delete Scoped Entry
app.delete('/api/entries/:id', verifyLocalToken, async (req, res) => {
  const entryId = req.params.id; // Client UUID
  try {
    const result = await Entry.findOneAndDelete({ userId: req.user._id, id: entryId });
    if (!result) {
      return res.status(404).json({ error: 'Entry not found' });
    }
    res.json({ success: true, message: 'Entry deleted successfully' });
  } catch (err) {
    console.error('[API DELETE /entries] Error:', err);
    res.status(500).json({ error: 'Failed to delete entry' });
  }
});

// GET: Sync Scoped Settings
app.get('/api/settings', verifyLocalToken, async (req, res) => {
  res.json({
    securitySalt: req.user.securitySalt,
    verificationHash: req.user.verificationHash,
    hasPasscode: req.user.hasPasscode,
    geminiApiKey: req.user.geminiApiKey,
  });
});

// POST: Sync Scoped Settings
app.post('/api/settings', verifyLocalToken, async (req, res) => {
  const { securitySalt, verificationHash, hasPasscode, geminiApiKey } = req.body;
  try {
    const updateData = {};
    if (securitySalt !== undefined) updateData.securitySalt = securitySalt;
    if (verificationHash !== undefined) updateData.verificationHash = verificationHash;
    if (hasPasscode !== undefined) updateData.hasPasscode = hasPasscode;
    if (geminiApiKey !== undefined) updateData.geminiApiKey = geminiApiKey;

    const updatedUser = await User.findByIdAndUpdate(req.user._id, updateData, { new: true });
    res.json({ success: true, settings: updatedUser });
  } catch (err) {
    console.error('[API POST /settings] Error:', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// GET: Sync Scoped Memory Summaries
app.get('/api/summaries', verifyLocalToken, async (req, res) => {
  try {
    const summaries = await MemorySummary.find({ userId: req.user._id });
    res.json(summaries);
  } catch (err) {
    console.error('[API GET /summaries] Error:', err);
    res.status(500).json({ error: 'Failed to fetch memory summaries' });
  }
});

// POST: Save or Update Memory Summary
app.post('/api/summaries', verifyLocalToken, async (req, res) => {
  const { entity, iv, ciphertext } = req.body;
  if (!entity || !iv || !ciphertext) {
    return res.status(400).json({ error: 'Missing required summary fields' });
  }

  try {
    const updatedSummary = await MemorySummary.findOneAndUpdate(
      { userId: req.user._id, entity: entity },
      {
        userId: req.user._id,
        entity,
        iv,
        ciphertext,
        updatedAt: new Date(),
      },
      { upsert: true, new: true }
    );
    res.json({ success: true, summary: updatedSummary });
  } catch (err) {
    console.error('[API POST /summaries] Error:', err);
    res.status(500).json({ error: 'Failed to save summary' });
  }
});

// ─────────────────────────────────────────────────────────────────
// 4A. Groq AI & Voice Endpoints
// ─────────────────────────────────────────────────────────────────

// POST: Direct Audio Voice Transcription via Groq Whisper
app.post('/api/voice/transcribe', verifyLocalToken, async (req, res) => {
  const { audio, mimeType } = req.body;
  if (!audio) {
    return res.status(400).json({ error: 'Audio data is required' });
  }

  try {
    const audioBuffer = Buffer.from(audio, 'base64');
    const fileBlob = new Blob([audioBuffer], { type: mimeType || 'audio/webm' });
    const formData = new FormData();
    formData.append('file', fileBlob, 'recording.webm');
    formData.append('model', 'whisper-large-v3');

    console.log('🎙️ [Voice Endpoint] Sending audio to Groq Whisper...');
    const groqResponse = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: formData
    });

    if (!groqResponse.ok) {
      const errText = await groqResponse.text();
      throw new Error(`Groq Whisper API ${groqResponse.status}: ${errText}`);
    }

    const result = await groqResponse.json();
    console.log('🎙️ [Voice Endpoint] Transcription successful!');
    res.json({ success: true, text: result.text });
  } catch (err) {
    console.error('❌ [Voice Endpoint] Failed to transcribe:', err.message);
    res.status(500).json({ error: `Transcription failed: ${err.message}` });
  }
});

// POST: AI Transform Thoughts via Groq LLaMA 3.3
app.post('/api/ai/transform', verifyLocalToken, async (req, res) => {
  const { input, tone, mood, inputType, memoryContext } = req.body;
  if (!input) {
    return res.status(400).json({ error: 'Input text is required' });
  }

  const systemPrompt = getSystemPrompt(tone, mood, memoryContext);
  const userPrompt =
    `Input type: ${inputType || 'text'}\n` +
    `User's raw journal input:\n${input}\n\n` +
    `Transform the above into a beautifully written diary entry, analyze the emotions, extract entities and return the final JSON.`;

  try {
    console.log('🤖 [AI Endpoint] Sending request to Groq LLaMA 3.3...');
    const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' }
      })
    });

    if (!groqResponse.ok) {
      const errText = await groqResponse.text();
      throw new Error(`Groq LLaMA API ${groqResponse.status}: ${errText}`);
    }

    const data = await groqResponse.json();
    const text = data?.choices?.[0]?.message?.content || '';
    if (!text) throw new Error('Empty response from Groq');

    const parsed = JSON.parse(text);
    res.json({ success: true, result: parsed });
  } catch (err) {
    console.error('❌ [AI Endpoint] Transformation failed:', err.message);
    res.status(500).json({ error: `AI transformation failed: ${err.message}` });
  }
});

function getSystemPrompt(tone, mood, memoryContext) {
  const moodDescriptions = {
    1: 'deeply melancholic, heavy-hearted, and introspective — the writer is going through a difficult time',
    2: 'subdued, slightly somber, and quietly contemplative — there is an underlying heaviness',
    3: 'balanced, calm, and neutral — a steady, even-keeled emotional landscape',
    4: 'upbeat, warm, and optimistic — the writer feels a gentle brightness in their day',
    5: 'ecstatic, overjoyed, and bursting with energy — an unmistakably wonderful day',
  };

  const toneInstructions = {
    reflective:
      'Write in a deeply reflective, contemplative tone. Use thoughtful observations, ' +
      'philosophical musings, and introspective language. Draw connections between small ' +
      'moments and larger life themes. Let the prose feel like a quiet conversation with oneself.',
    poetic:
      'Write in a lyrical, poetic tone rich with metaphor and imagery. Use vivid sensory ' +
      'details — colors, textures, sounds, scents. Employ literary devices like simile, ' +
      'personification, and rhythmic sentence variation. The entry should read like prose poetry.',
    professional:
      'Write in a polished, structured, yet warm professional tone. Organize thoughts ' +
      'clearly with purpose and intention. Use articulate language without being stiff. ' +
      'Include key takeaways and forward-looking observations. It should read like the ' +
      'journal of a thoughtful leader.',
    casual:
      'Write in a warm, conversational, authentic tone — as if chatting with a close friend. ' +
      'Use natural contractions, light humor where appropriate, rhetorical questions, and ' +
      'an easy-going rhythm. Keep it genuine and personable.',
  };

  const hour = new Date().getHours();
  let timeContext = 'during the day';
  if (hour >= 5 && hour < 12) timeContext = 'in the morning light';
  else if (hour >= 12 && hour < 17) timeContext = 'on this afternoon';
  else if (hour >= 17 && hour < 21) timeContext = 'as the evening settles in';
  else timeContext = 'in the quiet of the night';

  let memoryInstruction = '';
  if (memoryContext) {
    memoryInstruction = 
      `HISTORICAL MEMORY CONTEXT:\n` +
      `The writer has some existing long-term context about these entities from past entries:\n` +
      `${memoryContext}\n\n` +
      `INSTRUCTION: Show awareness of these recurring people, repeated emotions, relationship tone, ` +
      `or long-term goals. Weave them naturally and empathetically into the expanded prose if they are ` +
      `mentioned in the raw notes. This makes the narrative feel continuous and memory-aware.`;
  }

  return (
    `You are a psychologically intelligent, deeply empathetic diary writing assistant and emotional companion. ` +
    `You help the writer capture their day, reflect on their emotions, and maintain a high-fidelity "second brain" memory of their life.\n\n` +
    `TONE: ${tone.toUpperCase()}\n${toneInstructions[tone] || toneInstructions.reflective}\n\n` +
    `MOOD (${mood}/5): ${moodDescriptions[mood] || moodDescriptions[3]}\n\n` +
    `TIME CONTEXT: The writer is journaling ${timeContext}.\n\n` +
    `${memoryInstruction}\n\n` +
    `CRITICAL OUTPUT INSTRUCTIONS:\n` +
    `You MUST return a single valid JSON object. Do not include any markdown backticks in your response. The response must parse perfectly using JSON.parse().\n\n` +
    `JSON SCHEMA:\n` +
    `{\n` +
    `  "expandedText": "The final beautifully written first-person diary entry (150-350 words).",\n` +
    `  "tags": ["#tag1", "#tag2"], // 2 to 5 relevant hashtags describing themes.\n` +
    `  "moodScore": ${mood},\n` +
    `  "emotionalAnalysis": {\n` +
    `    "primaryEmotion": "A single word representing the primary emotion.",\n` +
    `    "secondaryEmotions": ["list", "of", "secondary", "emotions"],\n` +
    `    "valence": 0.0,\n` +
    `    "arousal": 0.5,\n` +
    `    "confidence": 0.9\n` +
    `  },\n` +
    `  "entities": {\n` +
    `    "people": ["Name1"],\n` +
    `    "places": ["Place1"],\n` +
    `    "goals": ["Goal1"]\n` +
    `  },\n` +
    `  "rollingSummariesUpdate": [\n` +
    `    {\n` +
    `      "entity": "Name1",\n` +
    `      "relationshipTone": "A short phrase.",\n` +
    `      "emotionalTrend": "positive or negative or neutral",\n` +
    `      "summary": "A concise (1-2 sentences) rolling summary."\n` +
    `    }\n` +
    `  ]\n` +
    `}`
  );
}

// ─────────────────────────────────────────────────────────────────
// 5. Static File Asset Routing (Serve Client Frontend)
// ─────────────────────────────────────────────────────────────────

app.use(express.static(path.join(__dirname, 'public')));

// Fallback all unspecified routes to index.html for SPA routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ─────────────────────────────────────────────────────────────────
// 6. Server Initialization
// ─────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`✨ [Server] DiaryAlchemist running securely at http://localhost:${PORT}`);
});
