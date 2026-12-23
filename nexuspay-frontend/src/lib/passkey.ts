import { api } from "./api";

type Asked<T> = { challenge: string; options: T };

function supported() {
  if (!window.PublicKeyCredential?.parseCreationOptionsFromJSON)
    throw new Error("This browser cannot use passkeys here. Update it, or use your password.");
}
/** The browser reports a closed prompt as an error, but the person simply changed their mind. */
async function prompt(open: Promise<Credential | null>) {
  const made = await open.catch((e: DOMException) => {
    throw new Error(
      e.name === "InvalidStateError" ? "This device already has a passkey for you." : "The passkey prompt was closed.",
    );
  });
  return (made as PublicKeyCredential).toJSON();
}

export async function addPasskey(name: string) {
  supported();
  const { challenge, options } = await api<Asked<PublicKeyCredentialCreationOptionsJSON>>("account/passkeys/options", {});
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const credential = await prompt(navigator.credentials.create({ publicKey }));
  await api("account/passkeys", { challenge, credential, name });
}

export async function signInWithPasskey() {
  supported();
  const { challenge, options } = await api<Asked<PublicKeyCredentialRequestOptionsJSON>>("public/passkeys/options", {});
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
  const credential = await prompt(navigator.credentials.get({ publicKey }));
  await api("public/passkeys/login", { challenge, credential });
}
