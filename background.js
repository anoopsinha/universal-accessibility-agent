// Background service worker for the Universal Accessibility Agent
console.log("Accessibility Agent Background Worker started.");

// Listen for keyboard shortcut triggers
chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-agent') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs.length === 0) return;
      chrome.tabs.sendMessage(tabs[0].id, { action: 'toggle-agent-ui' });
    });
  } else if (command === 'toggle-microphone') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs.length === 0) return;
      chrome.tabs.sendMessage(tabs[0].id, { action: 'toggle-microphone' });
    });
  }
});

// Handle TTS requests from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'speak') {
    chrome.tts.speak(request.text, { 'rate': 1.0 }, () => {
      sendResponse({ success: true });
    });
    return true; // Keep message channel open for async response
  }
});


// trigger local playwright server to run a script
function triggerAutomation() {
  fetch('http://localhost:3000/run-script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ task: 'scrape-research' })
  })
    .then(response => response.json())
    .then(data => console.log('Automation started:', data))
    .catch(err => console.error('Bridge server not running:', err));
}
