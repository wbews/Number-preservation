const VAULT_SALT = new TextEncoder().encode('ESIM_VAULT_SECURE_SALT'); // 固定 Salt

// ArrayBuffer 转 Base64
function bufferToBase64(buf) {
  let binary = '';
  let bytes = new Uint8Array(buf);
  let len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

// Base64 转 ArrayBuffer
function base64ToBuffer(base64) {
  let binary_string = window.atob(base64);
  let len = binary_string.length;
  let bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary_string.charCodeAt(i);
  }
  return bytes.buffer;
}

// 派生加密密钥
async function deriveCryptoKey(password) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: VAULT_SALT, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// 加密字符串
async function encryptString(plainText, key) {
  if (!plainText) return '';
  try {
    const enc = new TextEncoder();
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const cipherBuffer = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      enc.encode(plainText)
    );
    const ivBase64 = bufferToBase64(iv);
    const cipherBase64 = bufferToBase64(cipherBuffer);
    return `AES-GCM:${ivBase64}:${cipherBase64}`;
  } catch (e) {
    console.error('加密失败', e);
    throw new Error('加密失败');
  }
}

// 解密字符串
async function decryptString(encryptedText, key) {
  if (!encryptedText) return '';
  if (!encryptedText.startsWith('AES-GCM:')) return encryptedText; // 兼容未加密的旧数据
  try {
    const parts = encryptedText.split(':');
    const iv = new Uint8Array(base64ToBuffer(parts[1]));
    const cipher = base64ToBuffer(parts[2]);
    const plainBuffer = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, cipher);
    return new TextDecoder().decode(plainBuffer);
  } catch (e) {
    console.error('解密失败', e);
    return '🔒解密失败(主密码错误)';
  }
}
