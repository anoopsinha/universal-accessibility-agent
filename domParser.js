// domParser.js - Logic for extracting the Accessibility Tree

class DOMParser {
  constructor() {
    this.interactiveElements = new Map();
    this.nextId = 1;
  }

  // Check if an element is visible to the user
  isVisible(element) {
    if (element.nodeType !== Node.ELEMENT_NODE) return true; // Text nodes are handled by parent
    
    // Check computed style
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }

    // Check ARIA hidden
    if (element.getAttribute('aria-hidden') === 'true') {
      return false;
    }

    // Zero dimensions
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
        // Exception for inline elements that might have 0 width/height but contain text
        if (style.display !== 'inline') return false;
    }

    return true;
  }

  isInteractive(element) {
    const tagName = element.tagName.toLowerCase();
    const interactiveTags = ['a', 'button', 'input', 'select', 'textarea', 'details', 'summary', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
    if (interactiveTags.includes(tagName)) return true;
    
    // Check role attribute
    const role = element.getAttribute('role');
    if (role) {
      const interactiveRoles = ['button', 'link', 'checkbox', 'menuitem', 'option', 'radio', 'switch', 'tab'];
      if (interactiveRoles.includes(role)) return true;
    }

    // elements with positive tabindex are clearly meant to be interactive
    if (element.hasAttribute('tabindex') && parseInt(element.getAttribute('tabindex')) >= 0) return true;

    return false;
  }

  // Recursive parsing
  parseNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.trim();
      return text ? { type: 'text', text } : null;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return null;

    const element = node;
    const tagName = element.tagName.toLowerCase();

    // Skip ignored tags
    const ignoredTags = ['script', 'style', 'noscript', 'svg', 'canvas', 'iframe'];
    if (ignoredTags.includes(tagName)) return null;

    // Skip agent UI itself
    if (element.id === 'uaa-container') return null;

    // Skip hidden elements
    if (!this.isVisible(element)) return null;

    let nodeObj = {
      tag: tagName,
      attributes: {}
    };

    // Capture useful attributes
    if (element.id) nodeObj.attributes.id = element.id;
    if (element.getAttribute('aria-label')) nodeObj.attributes['aria-label'] = element.getAttribute('aria-label');
    if (element.alt) nodeObj.attributes.alt = element.alt;
    if (element.placeholder) nodeObj.attributes.placeholder = element.placeholder;
    if (element.type) nodeObj.attributes.type = element.type;
    if (element.name) nodeObj.attributes.name = element.name;
    if (element.value && (tagName === 'input' || tagName === 'textarea')) nodeObj.attributes.value = element.value;

    // Process interactivity
    if (this.isInteractive(element)) {
      const uaaId = this.nextId++;
      element.setAttribute('data-uaa-id', uaaId); // Tag the actual DOM node
      this.interactiveElements.set(uaaId, element); // Store reference for executing actions later
      nodeObj.uaaId = uaaId; // Add ID to the tree for the LLM
      nodeObj.interactive = true;
    }

    // Parse children
    nodeObj.children = [];
    for (let child of element.childNodes) {
      const parsedChild = this.parseNode(child);
      if (parsedChild) {
        nodeObj.children.push(parsedChild);
      }
    }

    // Simplify: if a non-interactive element has no children (and no text meaning), prune it
    if (nodeObj.children.length === 0 && !nodeObj.interactive && tagName !== 'img' && tagName !== 'input') {
        return null;
    }

    // Flattening (optimization for token usage)
    if (nodeObj.children.length === 1 && nodeObj.children[0].type === 'text' && !nodeObj.interactive && Object.keys(nodeObj.attributes).length === 0) {
       // Just fold text into non-interactive containers like <span> or <p> to save tokens
       nodeObj.text = nodeObj.children[0].text;
       delete nodeObj.children;
    }

    return nodeObj;
  }

  getSimplifiedDOM() {
    this.interactiveElements.clear(); // Reset on fresh parse
    this.nextId = 1;

    // Clean up old tags in DOM
    document.querySelectorAll('[data-uaa-id]').forEach(el => el.removeAttribute('data-uaa-id'));

    return this.parseNode(document.body);
  }

  // Format to a readable string for the LLM
  formatTreeForLLM(treeNode, indent = 0) {
      if (!treeNode) return "";
      
      let result = "  ".repeat(indent);
      
      if (treeNode.type === 'text') {
          return result + '"' + treeNode.text + '"\n';
      }

      result += `<${treeNode.tag}`;
      if (treeNode.uaaId) result += ` id=${treeNode.uaaId}`;
      if (treeNode.attributes) {
          if (treeNode.attributes['aria-label']) result += ` aria-label="${treeNode.attributes['aria-label']}"`;
          if (treeNode.attributes.placeholder) result += ` placeholder="${treeNode.attributes.placeholder}"`;
          if (treeNode.attributes.alt) result += ` alt="${treeNode.attributes.alt}"`;
          if (treeNode.attributes.type) result += ` type="${treeNode.attributes.type}"`;
          if (treeNode.attributes.value) result += ` value="${treeNode.attributes.value}"`;
      }
      result += ">";

      if (treeNode.text) {
          result += ` ${treeNode.text} </${treeNode.tag}>\n`;
      } else if (treeNode.children && treeNode.children.length > 0) {
          result += "\n";
          for (let child of treeNode.children) {
              result += this.formatTreeForLLM(child, indent + 1);
          }
          result += "  ".repeat(indent) + `</${treeNode.tag}>\n`;
      } else {
          result += `</${treeNode.tag}>\n`;
      }

      return result;
  }
}

// Global instance attached to window so content.js can use it
window.uaaParser = new DOMParser();
