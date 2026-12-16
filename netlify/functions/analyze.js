// MIKAYLA — AI Outfit Analyzer
// Endpoint: POST /api/analyze
// Body: { imageUrl?, imageBase64?, mediaType?, city? }
//
// Identifies every piece in a photo and returns similar shopping links for each piece.
// City notes are editorial context. Do not present them as a live trend ranking.
// Required: ANTHROPIC_API_KEY

const CORS_HEADERS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type':                 'application/json',
};

function isSafePublicImageUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) return false;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host === '0.0.0.0' || host === '::1') return false;
    if (/^(?:10|127)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return false;
    const private172 = host.match(/^172\.(\d{1,3})\./);
    if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false;
    return true;
  } catch (_) {
    return false;
  }
}

// Budget-tiered retailers
const TIERS = {
  luxury: [
    { name: 'FARFETCH',     url: 'https://www.farfetch.com/shopping/women/search/items.aspx?q='           },
    { name: 'Net-a-Porter', url: 'https://www.net-a-porter.com/en-gb/search?q=' },
    { name: 'SSENSE',       url: 'https://www.ssense.com/en-us/women?q='         },
    { name: 'Shopbop',      url: 'https://www.shopbop.com/search/?q='            },
  ],
  mid: [
    { name: 'Revolve',      url: 'https://www.revolve.com/r/Search.jsp?search='            },
    { name: 'ASOS',         url: 'https://www.asos.com/search/?q='               },
    { name: 'Anthropologie', url: 'https://www.anthropologie.com/search?text='   },
    { name: '& Other Stories', url: 'https://www.stories.com/en_eur/search?q='  },
  ],
  budget: [
    { name: 'Zara',         url: 'https://www.zara.com/gb/en/search?searchTerm=' },
    { name: 'Mango',        url: 'https://shop.mango.com/gb/women/all-products/search?q='              },
    { name: 'H&M',          url: 'https://www2.hm.com/en_gb/search-results.html?q=' },
    { name: 'ASOS Sale',    url: 'https://www.asos.com/search/?q=sale+'       },
  ],
};

function buildTieredLinks(piece) {
  const luxQuery    = piece.search_query_luxury  || piece.search_query || piece.description;
  const midQuery    = piece.search_query_mid     || piece.search_query || piece.description;
  const budgetQuery = piece.search_query_budget  || piece.search_query || piece.description;
  return {
    luxury: TIERS.luxury.map(r => ({ retailer: r.name, url: r.url + encodeURIComponent(luxQuery) })),
    mid:    TIERS.mid.map(r => ({ retailer: r.name, url: r.url + encodeURIComponent(midQuery) })),
    budget: TIERS.budget.map(r => ({ retailer: r.name, url: r.url + encodeURIComponent(budgetQuery) })),
  };
}

const CITY_CONTEXT = {
  paris:            'Paris: tailored layers, ballet flats, wide-leg trousers, silk camisoles, and small structured bags.',
  milan:            'Milan: sharp blazers, pointed-toe loafers, and fine jewellery in a polished proportion.',
  rome:             'Rome: floral midi dresses, straw hats, and linen by day, with a smarter finish for dinner. Covered shoulders for churches.',
  santorini:        'Santorini: white linen, flat leather sandals, raffia, and fine gold jewellery.',
  mykonos:          'Mykonos: linen sets by day and a more dressed silhouette in the evening.',
  ibiza:            'Ibiza: crochet, linen, wide-leg trousers, and long dresses in light colours.',
  'french riviera': 'French Riviera: navy, white, and Breton stripes, with gold jewellery as a quiet accent.',
  nice:             'Nice: navy and white, including the Breton stripe, in an easy coastal proportion.',
  'amalfi coast':   'Amalfi Coast: linen and flat sandals suited to hills and heat.',
  positano:         'Positano: linen sets, flat sandals, and raffia.',
  dubrovnik:        'Dubrovnik: smart casual pieces that can walk the old city.',
  lisbon:           'Lisbon: light layers and loafers for hills and Atlantic wind.',
  barcelona:        'Barcelona: colour, espadrilles, woven bags, and prints.',
  amsterdam:        'Amsterdam: earth tones, boxy layers, and pieces that work on a bike.',
  'new york':       'New York: wide-leg trousers, a clean shoe, and a considered bag.',
  new_york:         'New York: wide-leg trousers, a clean shoe, and a considered bag.',
  tokyo:            'Tokyo: precise proportions and a finished presentation.',
  dubai:            'Dubai: light coverage, wide-leg sets, and a modest evening finish.',
  london:           'London: layered tailoring, loafers, and an oversized blazer.',
};

exports.handler = async function(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: CORS_HEADERS, body: JSON.stringify({ error: 'POST only' }) };
  }

  const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  if (!ANTHROPIC_API_KEY) {
    const demoCity = (() => { try { return JSON.parse(event.body || '{}').city || 'Paris'; } catch(e) { return 'Paris'; } })();
    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        _demo: true,
        overall_vibe: 'Your look was received. Visual analysis is not configured in this environment.',
        aesthetic_label: 'Not analysed',
        overall_rating: '',
        rating_reason: 'Visual analysis is not configured in this environment.',
        trend_relevance: {
          city: demoCity,
          verdict: 'No live trend signal is connected for this request.',
        },
        pieces: [],
        missing_pieces: [],
        city_styling_tip: '',
      }),
    };
  }

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch (e) { return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Invalid JSON' }) }; }

  const { imageUrl, imageBase64, mediaType = 'image/jpeg', city = 'Paris' } = body;
  if (!imageUrl && !imageBase64) {
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Provide imageUrl or imageBase64' }) };
  }
  if (imageUrl && !isSafePublicImageUrl(imageUrl)) {
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Use a public HTTPS image URL' }) };
  }

  const imageBlock = imageBase64
    ? { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } }
    : { type: 'image', source: { type: 'url', url: imageUrl } };

  const cityKey     = city.toLowerCase().replace(/\s+/g, ' ').trim();
  const cityContext = CITY_CONTEXT[cityKey] || CITY_CONTEXT[cityKey.replace(/ /g, '_')] || `${city}: dress for the climate, the walking, and the occasion.`;

  const systemPrompt = `You are MIKAYLA, a fashion stylist and visual style analyst. Identify every clothing piece, shoe, bag, and accessory in the outfit photo, then describe how the look relates to the destination.

City styling notes for ${city}: ${cityContext}

These notes are editorial context, not a live ranking. Do not claim that a piece or look is trending, rising, viral, or dominating a platform unless the user message includes live signal data that says so. Do not invent prices.

Respond ONLY with clean valid JSON. No markdown, no explanation outside the JSON.`;

  const userPrompt = `Analyse this outfit photo in full detail.

Return ONLY this exact JSON (no other text):
{
  "overall_vibe": "One evocative sentence — make it feel like a fashion editor wrote it",
  "aesthetic_label": "A short style name for this outfit, such as quiet tailoring or coastal linen",
  "trend_relevance": {
    "city": "${city}",
    "score": null,
    "verdict": "How this look relates to ${city}. Do not claim it is trending unless live signals were provided.",
    "key_trend_alignment": [],
    "what_locals_notice": "One observation about how a local would read this outfit"
  },
  "pieces": [
    {
      "id": "piece_1",
      "category": "blazer",
      "description": "Oversized camel double-breasted blazer, notched lapels, falls to hip",
      "color": "camel",
      "material_guess": "wool blend",
      "style_notes": "Relaxed fit, structured shoulders — the silhouette doing all the work",
      "brand_guess": "Looks like Toteme, Sandro, or Mango",
      "trend_score": null,
      "trend_note": "A styling note for this piece in ${city}. Do not claim it is trending.",
      "search_query": "camel oversized double breasted blazer women",
      "search_query_luxury": "camel oversized blazer Toteme Sandro women",
      "search_query_mid": "camel oversized blazer women relaxed fit",
      "search_query_budget": "camel blazer women oversized",
      "price_luxury": "",
      "price_mid": "",
      "price_budget": ""
    }
  ],
  "missing_pieces": [
    {
      "suggestion": "Piece name",
      "why": "Why it would elevate this exact look",
      "search_query": "search term",
      "search_query_luxury": "luxury version search",
      "search_query_mid": "mid version search",
      "search_query_budget": "budget version search",
      "price_range": "",
      "priority": "high"
    }
  ],
  "city_styling_tip": "What a local in ${city} would do differently — specific and actionable",
  "overall_rating": "Chic|Nearly There|Needs Work",
  "rating_reason": "One honest sentence explaining the rating"
}

Rules:
- Identify EVERY visible item including jewellery, belt, hat, sunglasses
- Be very specific on cuts, colours, and materials — vague descriptions don't help
- Set trend_score to null. Do not invent a trend score or a price.
- Leave price_luxury, price_mid, price_budget, and price_range empty
- search_query_luxury should name luxury brands; search_query_budget should use generic terms
- Do not describe retailer search links as exact matches
- Do not claim the look is trending, viral, or dominating a social platform
- Give exactly 1–3 missing_pieces
- overall_rating must be exactly one of: Chic, Nearly There, Needs Work`;

  try {
    const apiResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL && process.env.ANTHROPIC_MODEL !== 'claude-sonnet-5'
          ? process.env.ANTHROPIC_MODEL
          : 'claude-sonnet-4-20250514',
        max_tokens: 3000,
        system: systemPrompt,
        messages: [{ role: 'user', content: [imageBlock, { type: 'text', text: userPrompt }] }],
      }),
    });

    if (!apiResponse.ok) {
      const errText = await apiResponse.text();
      console.error('Anthropic error:', apiResponse.status, errText);
      let providerType = 'provider_error';
      try {
        const providerError = JSON.parse(errText)?.error || {};
        providerType = providerError.type || providerType;
      } catch (_) {}
      const safeMessage = apiResponse.status === 401
        ? 'The visual AI credential needs to be refreshed.'
        : apiResponse.status === 404
          ? 'The configured visual AI model is unavailable.'
          : apiResponse.status === 429
            ? 'The visual scanner is temporarily at capacity.'
            : 'The visual scanner is temporarily unavailable.';
      return {
        statusCode: 502,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: safeMessage, providerStatus: apiResponse.status, providerType }),
      };
    }

    const claudeData = await apiResponse.json();
    const rawText    = (claudeData.content || [])[0]?.text || '';
    const jsonText   = rawText.replace(/^```[a-z]*\n?/m, '').replace(/\n?```$/m, '').trim();

    let analysis;
    try { analysis = JSON.parse(jsonText); }
    catch (e) {
      console.error('JSON parse error. Raw:', rawText.slice(0, 400));
      return { statusCode: 502, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Could not parse AI response. Please try again.' }) };
    }

    // Enrich pieces with tiered buy links
    if (Array.isArray(analysis.pieces)) {
      analysis.pieces = analysis.pieces.map(piece => ({
        ...piece,
        buy_tiers: buildTieredLinks(piece),
      }));
    }

    // Enrich missing pieces with tiered buy links
    if (Array.isArray(analysis.missing_pieces)) {
      analysis.missing_pieces = analysis.missing_pieces.map(mp => ({
        ...mp,
        buy_tiers: buildTieredLinks(mp),
      }));
    }

    return { statusCode: 200, headers: CORS_HEADERS, body: JSON.stringify(analysis) };

  } catch (err) {
    console.error('analyze error:', err);
    return { statusCode: 500, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Analysis failed', details: err.message }) };
  }
};
