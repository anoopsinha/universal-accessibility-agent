// Content script injected into every page
console.log("Accessibility Agent Content Script Loaded.");

let agentUiActive = false;
let agentContainer = null;
let recognition = null;
let isListening = false;
let chatHistory = [];
let lastTargetId = null;

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'toggle-agent-ui') {
    toggleAgentUI();
  } else if (request.action === 'toggle-microphone') {
    if (!agentUiActive) toggleAgentUI();
    // Use a tiny timeout to ensure the UI has time to initialize variables if it was just opened
    setTimeout(() => toggleListening(), 50);
  }
});

function toggleAgentUI() {
  if (agentUiActive) {
    if (agentContainer) agentContainer.style.display = 'none';
    agentUiActive = false;
  } else {
    if (!agentContainer) {
      createAgentUI();
    }
    agentContainer.style.display = 'flex';
    // Announce to screen readers that agent is open
    agentContainer.focus();
    agentUiActive = true;
  }
}

function createAgentUI() {
  agentContainer = document.createElement('div');
  agentContainer.id = 'uaa-container';
  agentContainer.setAttribute('role', 'dialog');
  agentContainer.setAttribute('aria-label', 'Universal Accessibility Agent');
  agentContainer.tabIndex = -1; // Allow focusing via JS

  // Inject Google Fonts for modern typography
  const fontLink = document.createElement('link');
  fontLink.rel = 'stylesheet';
  fontLink.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap';
  document.head.appendChild(fontLink);

  agentContainer.innerHTML = `
    <div id="uaa-header">
      <span class="uaa-title">Accessibility Agent</span>
      <button id="uaa-close" aria-label="Close Agent" title="Close Agent">×</button>
    </div>
    <div id="uaa-chat" aria-live="polite">
      <div class="uaa-message uaa-system-message">
        Hi! How can I help you navigate exploring this page today?
      </div>
    </div>
    <div id="uaa-input-area">
      <input type="text" id="uaa-text-input" placeholder="Ask a question or give a command..." aria-label="Command input" />
      <button id="uaa-send-btn" aria-label="Send" title="Send Message">Send</button>
      <button id="uaa-voice-btn" aria-label="Start Voice Input" title="Toggle Voice Input">🎤</button>
      <button id="uaa-reading-mode-btn" aria-label="Toggle Reading Mode" title="Toggle Reading Mode">👓</button>
    </div>
  `;
  document.body.appendChild(agentContainer);

  document.getElementById('uaa-close').addEventListener('click', toggleAgentUI);

  // Setup Interaction Listeners
  setupInteraction();
}

function setupInteraction() {
  const sendBtn = document.getElementById('uaa-send-btn');
  const voiceBtn = document.getElementById('uaa-voice-btn');
  const readingBtn = document.getElementById('uaa-reading-mode-btn');
  const textInput = document.getElementById('uaa-text-input');

  sendBtn.addEventListener('click', () => handleUserCommand(textInput.value));
  textInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleUserCommand(textInput.value);
  });

  readingBtn.addEventListener('click', toggleReadingMode);

  // Speech Recognition Setup
  if ('webkitSpeechRecognition' in window) {
    recognition = new webkitSpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      textInput.value = transcript;
      handleUserCommand(transcript);
    };

    recognition.onend = () => {
      isListening = false;
      voiceBtn.style.backgroundColor = '#ef4444'; // Red (off)
      voiceBtn.textContent = '🎤';
    };

    voiceBtn.addEventListener('click', toggleListening);
  } else {
    voiceBtn.style.display = 'none'; // Hide if not supported
    console.warn("Speech recognition not supported in this browser.");
  }
}

function toggleListening() {
  if (!recognition) return;
  const voiceBtn = document.getElementById('uaa-voice-btn');

  if (isListening) {
    recognition.stop();
  } else {
    try {
      recognition.start();
      isListening = true;
      voiceBtn.style.backgroundColor = '#10b981'; // Green (listening)
      voiceBtn.textContent = '🛑';
      speak("I am listening.");
    } catch (e) {
      console.warn("Speech start error", e);
    }
  }
}

let isReadingMode = false;
let currentFontScale = 100;

function toggleReadingMode() {
  if (!isReadingMode) {
    document.body.classList.add('uaa-reading-mode');
    isReadingMode = true;
    currentFontScale = 110;
    document.documentElement.style.setProperty('--uaa-font-scale', currentFontScale + '%');
    speak("Reading mode enabled. Text scaled by 10 percent.");
  } else {
    if (currentFontScale < 200) {
      currentFontScale += 10;
      document.documentElement.style.setProperty('--uaa-font-scale', currentFontScale + '%');
      speak(`Text scaled to ${currentFontScale} percent.`);
    } else {
      document.body.classList.remove('uaa-reading-mode');
      isReadingMode = false;
      currentFontScale = 100;
      speak("Reading mode disabled.");
    }
  }
}

function handleUserCommand(command) {
  if (!command.trim()) return;

  // Clear input
  document.getElementById('uaa-text-input').value = '';

  // Add user message to UI
  addMessageToUI(command, 'user');

  // Trigger Action Processing
  processCommand(command);
}

function addMessageToUI(text, sender, id = null) {
  const chatArea = document.getElementById('uaa-chat');
  const msgDiv = document.createElement('div');
  msgDiv.className = `uaa-message uaa-${sender}-message`;
  msgDiv.textContent = text;
  if (id) msgDiv.id = `msg-${id}`;
  chatArea.appendChild(msgDiv);
  chatArea.scrollTop = chatArea.scrollHeight;
}

function removeMessageFromUI(id) {
  const msg = document.getElementById(`msg-${id}`);
  if (msg) msg.remove();
}

function speak(text) {
  // Use Chrome Extension TTS if possible, otherwise fallback to Web Speech API
  chrome.runtime.sendMessage({ action: 'speak', text: text }, (response) => {
    if (chrome.runtime.lastError || !response || !response.success) {
      // Fallback to in-page speech synthesis
      const utterance = new SpeechSynthesisUtterance(text);
      window.speechSynthesis.speak(utterance);
    }
  });
}

// Call Google Gemini API
async function processCommandWithLLM(simplifiedDOM) {
  return new Promise((resolve) => {
    chrome.storage.local.get(['geminiApiKey'], async (data) => {
      const apiKey = data.geminiApiKey;
      if (!apiKey) {
        resolve({ text: "Please enter your Gemini API key in the extension settings to enable intelligence.", action: null });
        return;
      }

      const treeString = window.uaaParser.formatTreeForLLM(simplifiedDOM);
      const safeTreeString = treeString.substring(0, 100000);

      const focusContextStr = lastTargetId ? `\n\nCURRENT CONTEXT FOCUS: The user is currently focused on or reading the element with targetId ${lastTargetId}. Use this as your reference point for "that section", "it", "next", or "previous".` : "";

      const systemText = `You are a Universal Accessibility Agent navigating a webpage for a user.
You must use the provided Simplified Page Structure (HTML tags with target IDs) to decide what action to take next based on the conversation history.

CRITICAL READING INSTRUCTIONS:
- When asked to read a specific section, you must STOP before reading the rest of the page.
- Webpage HTML is often flat. A semantic "section" begins at a heading tag (h1-h6) and ends EXACTLY before the next heading tag. 
- You must ONLY output the text located between the target heading and the next heading. Do not include anything else.
- If the user refers to "that section" or "it", infer the target segment from the CURRENT CONTEXT FOCUS or immediately preceding conversation history.
${focusContextStr}

Current Simplified Page Structure:
${safeTreeString}

Respond ONLY with a valid JSON object in this format (nothing else):
{
  "text": "What you want to say or read out loud",
  "action": { "type": "click" | "input" | "scroll" | "go_back", "targetId": 123, "value": "text to type" },
  "contextId": 123
}
If no interaction action is needed, omit the "action" field. If the type is "go_back", omit the "targetId" and "value" fields. YOU MUST include "contextId" set to the targetId of the heading/element you are currently interacting with or reading, so you can remember your place!`;

      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemText }] },
            contents: chatHistory,
            generationConfig: { responseMimeType: "application/json" }
          })
        });

        const result = await response.json();
        if (result.error) {
          console.error("Gemini Error:", result.error);
          resolve({ text: "API Error: " + result.error.message, action: null });
          return;
        }

        const textResponse = result.candidates[0].content.parts[0].text;
        const cleanText = textResponse.replace(/```json\n?/g, '').replace(/```/g, '').trim();
        const parsedResponse = JSON.parse(cleanText);
        resolve(parsedResponse);
      } catch (e) {
        console.error("LLM Error:", e);
        resolve({ text: "Sorry, I had trouble parsing the AI service response.", action: null });
      }
    });
  });
}

async function processCommand(command) {
  const simplifiedDOM = window.uaaParser.getSimplifiedDOM();
  const typingId = Date.now();
  addMessageToUI("Thinking...", 'system', typingId);
  speak("Thinking.");

  // Add user command to history array
  chatHistory.push({ role: 'user', parts: [{ text: command }] });

  const llmResponse = await processCommandWithLLM(simplifiedDOM);

  removeMessageFromUI(typingId);

  addMessageToUI(llmResponse.text, 'system');
  speak(llmResponse.text);

  // Add model response to history array so it has context for the next command
  chatHistory.push({
    role: 'model',
    parts: [{ text: JSON.stringify(llmResponse) }]
  });

  // Track focus state explicitly
  if (llmResponse.contextId) {
    lastTargetId = llmResponse.contextId;
  } else if (llmResponse.action && llmResponse.action.targetId) {
    lastTargetId = llmResponse.action.targetId;
  }

  if (llmResponse.action) {
    executeAction(llmResponse.action);
  }
}

function executeAction(action) {
  if (!action || !action.type) return;

  if (action.type === 'go_back') {
    window.history.back();
    return;
  }

  if (!action.targetId) return;

  const element = window.uaaParser.interactiveElements.get(action.targetId);
  if (!element) {
    console.warn("Element not found for action", action);
    speak("I could not find the specific element to perform that action on.");
    return;
  }

  if (action.type === 'click') {
    highlightElement(element);
    element.click();
  } else if (action.type === 'input') {
    highlightElement(element);
    element.value = action.value || "";
    // Dispatch events to trigger JS frameworks
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (action.type === 'scroll') {
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function highlightElement(element) {
  const originalOutline = element.style.outline;
  element.style.outline = "4px solid #4f46e5"; // Violet highlight
  element.style.outlineOffset = "2px";
  setTimeout(() => { element.style.outline = originalOutline; }, 2000);
}
