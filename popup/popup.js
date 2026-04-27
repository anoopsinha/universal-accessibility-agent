document.addEventListener('DOMContentLoaded', () => {
  const apiKeyInput = document.getElementById('apiKey');
  const saveBtn = document.getElementById('saveBtn');

  // Request stored API key from chrome.storage
  chrome.storage.local.get(['geminiApiKey'], (result) => {
    if (result.geminiApiKey) {
      apiKeyInput.value = result.geminiApiKey;
    }
  });

  // Save functionality
  saveBtn.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (key) {
      chrome.storage.local.set({ geminiApiKey: key }, () => {
        const originalText = saveBtn.textContent;
        saveBtn.textContent = 'Saved Successfully!';
        saveBtn.style.backgroundColor = '#10b981'; // Success green
        
        setTimeout(() => { 
          saveBtn.textContent = originalText; 
          saveBtn.style.backgroundColor = '';
        }, 2000);
      });
    }
  });
});
