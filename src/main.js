// ==============================
// UTILS
// ==============================
function arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
}

function base64ToArrayBuffer(base64) {
    const binaryString = window.atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
}

let CURRENT_USER_ID = null;

// ==============================
// INIT
// ==============================
document.addEventListener("DOMContentLoaded", () => {

    const registerSection = document.getElementById("register-section");
    const pseudoInput = document.getElementById("pseudo-input");
    const generateBtn = document.getElementById("generate-btn");
    const displayEl = document.getElementById("aegis-id-display");
    const messagingSection = document.getElementById("messaging-section");
    const inboxSection = document.getElementById("inbox-section");

    messagingSection.style.display = "none";
    inboxSection.style.display = "none";

    // ==============================
    // SESSION
    // ==============================
    async function initSession() {
        try {
            // ⚠️ N'oublie pas de décommenter cette ligne et de supprimer "const existingID = null;" 
            // une fois que tu auras fini de tester la création de compte !
            const existingID = await window.__TAURI__.core.invoke('check_active_session');
         

            if (existingID) {
                CURRENT_USER_ID = existingID;
                displayEl.innerText = `Votre ID : ${existingID}`;

                registerSection.style.display = "none";
                messagingSection.style.display = "block";
                inboxSection.style.display = "block";
            }
        } catch (e) {
            console.error("Erreur session:", e);
        }
    }

    initSession();

    // ==============================
    // REGISTER
    // ==============================
    generateBtn.addEventListener("click", async () => {
        const pseudo = pseudoInput.value.trim();
        if (!pseudo) return;

        try {
            displayEl.innerText = "Création...";

            // CORRECTION: hash: { name: "SHA-256" }
            const keyPair = await crypto.subtle.generateKey(
                { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: { name: "SHA-256" } },
                true,
                ["encrypt", "decrypt"]
            );

            // CORRECTION: "RSA-PSS" au lieu de "RSASSA-PSS"
            const signingKeyPair = await crypto.subtle.generateKey(
                { name: "RSA-PSS", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: { name: "SHA-256" } },
                true,
                ["sign", "verify"]
            );

            const publicKey = arrayBufferToBase64(await crypto.subtle.exportKey("spki", keyPair.publicKey));
            const signingPublicKey = arrayBufferToBase64(await crypto.subtle.exportKey("spki", signingKeyPair.publicKey));

            const res = await fetch("http://51.178.31.219:3000/register", {
                method: "POST",
                headers: {"Content-Type":"application/json"},
                body: JSON.stringify({ publicKey, signingPublicKey, pseudo })
            });

            if (!res.ok) throw new Error("Erreur serveur");

            const data = await res.json();
            CURRENT_USER_ID = data.aegisID;

            displayEl.innerText = `Votre ID : ${CURRENT_USER_ID}`;

            // SAVE KEYS
            await window.__TAURI__.core.invoke('save_private_key', {
                id: CURRENT_USER_ID,
                key: arrayBufferToBase64(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey))
            });

            await window.__TAURI__.core.invoke('save_signing_key', {
                id: CURRENT_USER_ID,
                key: arrayBufferToBase64(await crypto.subtle.exportKey("pkcs8", signingKeyPair.privateKey))
            });

            registerSection.style.display = "none";
            messagingSection.style.display = "block";
            inboxSection.style.display = "block";

        } catch (e) {
            console.error(e);
            displayEl.innerText = "Erreur création";
        }
    });

    // ==============================
    // SEND MESSAGE
    // ==============================
    document.getElementById("send-btn").addEventListener("click", async () => {

        const recipientID = document.getElementById("recipient-id").value.trim();
        const message = document.getElementById("message-content").value.trim();
        const statusEl = document.getElementById("send-status"); // La petite div de statut

        if (!recipientID || !message) return;

        try {
            statusEl.innerText = "Chiffrement et envoi en cours...";
            statusEl.style.color = "var(--accent-color)";

            const res = await fetch(`http://51.178.31.219:3000/get-key/${recipientID}`);
            if (!res.ok) throw new Error("Destinataire introuvable");

            const data = await res.json();

            const recipientPublicKey = await crypto.subtle.importKey(
                "spki",
                base64ToArrayBuffer(data.publicKey),
                { name: "RSA-OAEP", hash: "SHA-256" },
                true,
                ["encrypt"]
            );

            // AES
            const aesKey = await crypto.subtle.generateKey(
                { name: "AES-GCM", length: 256 },
                true,
                ["encrypt"]
            );

            const iv = crypto.getRandomValues(new Uint8Array(12));

            const encryptedMessage = await crypto.subtle.encrypt(
                { name: "AES-GCM", iv },
                aesKey,
                new TextEncoder().encode(message)
            );

            const exportedAES = await crypto.subtle.exportKey("raw", aesKey);

            const encryptedKey = await crypto.subtle.encrypt(
                { name: "RSA-OAEP" },
                recipientPublicKey,
                exportedAES
            );

            // SIGN
            const privateSigningKeyBase64 = await window.__TAURI__.core.invoke('get_signing_key', {id: CURRENT_USER_ID});
            const privateSigningKey = await crypto.subtle.importKey(
                "pkcs8",
                base64ToArrayBuffer(privateSigningKeyBase64),
                { name: "RSA-PSS", hash: "SHA-256" }, 
                true,
                ["sign"]
            );

            const signature = await crypto.subtle.sign(
                { name: "RSA-PSS", saltLength: 32 }, 
                privateSigningKey,
                encryptedMessage
            );

            const sendRes = await fetch("http://51.178.31.219:3000/send-message", {
                method:"POST",
                headers:{"Content-Type":"application/json"},
                body: JSON.stringify({
                    recipientID,
                    senderID: CURRENT_USER_ID,
                    encryptedKey: arrayBufferToBase64(encryptedKey),
                    encryptedMessage: arrayBufferToBase64(encryptedMessage),
                    iv: arrayBufferToBase64(iv),
                    signature: arrayBufferToBase64(signature)
                })
            });

            if (!sendRes.ok) throw new Error("Erreur côté serveur lors de l'envoi");

            // --- NOUVEAUTÉ : FEEDBACK VISUEL ---
            statusEl.innerText = "Message envoyé avec succès ! ✅";
            statusEl.style.color = "#4CAF50"; // Vert
            document.getElementById("message-content").value = ""; // On vide le champ de texte
            
            // On efface le message de succès après 3 secondes
            setTimeout(() => {
                if (statusEl.innerText.includes("succès")) statusEl.innerText = "";
            }, 3000);

        } catch (e) {
            console.error("Erreur envoi:", e);
            statusEl.innerText = "Erreur: " + e.message;
            statusEl.style.color = "var(--error-color)"; // Rouge
        }
    });

    // ==============================
    // RECEIVE (AVEC VERIFY SIGNATURE)
    // ==============================
    document.getElementById("check-messages-btn").addEventListener("click", async () => {

        try {
            const res = await fetch(`http://51.178.31.219:3000/get-messages/${CURRENT_USER_ID}`);
            const data = await res.json();

            const privateKeyBase64 = await window.__TAURI__.core.invoke('get_private_key', {id: CURRENT_USER_ID});
            const privateKey = await crypto.subtle.importKey(
                "pkcs8",
                base64ToArrayBuffer(privateKeyBase64),
                { name: "RSA-OAEP", hash: "SHA-256" },
                true,
                ["decrypt"]
            );

            const list = document.getElementById("messages-list");
            list.innerHTML = "";

            for (const msg of data.messages) {

                try {
                    // =========================
                    // VERIFY SIGNATURE
                    // =========================
                    const senderSigningKey = await crypto.subtle.importKey(
                        "spki",
                        base64ToArrayBuffer(msg.signingPublicKey),
                        { name: "RSA-PSS", hash: "SHA-256" }, // CORRECTION ICI
                        true,
                        ["verify"]
                    );

                    const isValid = await crypto.subtle.verify(
                        { name: "RSA-PSS", saltLength: 32 }, // CORRECTION ICI
                        senderSigningKey,
                        base64ToArrayBuffer(msg.signature),
                        base64ToArrayBuffer(msg.encryptedMessage)
                    );

                    if (!isValid) {
                        console.warn("Message rejeté (signature invalide)");
                        continue;
                    }

                    // =========================
                    // DECRYPT
                    // =========================
                    const decryptedAES = await crypto.subtle.decrypt(
                        { name: "RSA-OAEP" },
                        privateKey,
                        base64ToArrayBuffer(msg.encryptedKey)
                    );

                    const aesKey = await crypto.subtle.importKey(
                        "raw",
                        decryptedAES,
                        { name: "AES-GCM" },
                        true,
                        ["decrypt"]
                    );

                    const decrypted = await crypto.subtle.decrypt(
                        { name: "AES-GCM", iv: base64ToArrayBuffer(msg.iv) },
                        aesKey,
                        base64ToArrayBuffer(msg.encryptedMessage)
                    );

                    const text = new TextDecoder().decode(decrypted);

                    // =========================
                    // DISPLAY
                    // =========================
                    const div = document.createElement("div");
                    div.style.padding = "10px";
                    div.style.background = "#222";
                    div.style.borderLeft = "4px solid #4CAF50";
                    div.style.marginBottom = "10px";

                    div.innerHTML = `
                        <div style="font-size:0.8em;color:#aaa;">
                            ✔️ ${msg.senderPseudo || "Anonyme"} (${msg.senderID})
                        </div>
                        <div>${text}</div>
                    `;

                    list.appendChild(div);

                } catch (e) {
                    console.error("Erreur message:", e);
                }
            }

        } catch (e) {
            console.error("Erreur réception:", e);
        }
    });
});
