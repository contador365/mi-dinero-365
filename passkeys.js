const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')),
  char => char.charCodeAt(0));
const encode = buffer => btoa(Array.from(new Uint8Array(buffer), byte => String.fromCharCode(byte)).join(''))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function supportsPasskeys() {
  return Boolean(globalThis.isSecureContext && globalThis.PublicKeyCredential
    && navigator.credentials?.create && navigator.credentials?.get);
}

function parseOptions(options, registering) {
  const parse = registering ? PublicKeyCredential.parseCreationOptionsFromJSON : PublicKeyCredential.parseRequestOptionsFromJSON;
  if (parse) return parse.call(PublicKeyCredential, options);
  const publicKey = {...options, challenge: decode(options.challenge)};
  if (registering) publicKey.user = {...options.user, id: decode(options.user.id)};
  const descriptors = registering ? 'excludeCredentials' : 'allowCredentials';
  if (options[descriptors]) publicKey[descriptors] = options[descriptors].map(item => ({...item, id: decode(item.id)}));
  return publicKey;
}

function serialize(credential, registering) {
  if (typeof credential.toJSON === 'function') return credential.toJSON();
  const response = credential.response;
  return {
    id: credential.id, rawId: encode(credential.rawId), type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: encode(response.clientDataJSON),
      ...(registering ? {attestationObject: encode(response.attestationObject), transports: response.getTransports?.()}
        : {authenticatorData: encode(response.authenticatorData), signature: encode(response.signature),
          userHandle: response.userHandle ? encode(response.userHandle) : null})
    }
  };
}

export async function passkeyResponse(options, registering) {
  if (!supportsPasskeys()) throw new Error('Este navegador no admite llaves de acceso. Puedes usar tu código por correo.');
  try {
    const publicKey = parseOptions(options, registering);
    const credential = registering
      ? await navigator.credentials.create({publicKey})
      : await navigator.credentials.get({publicKey});
    if (!credential) throw new DOMException('Solicitud cancelada.', 'NotAllowedError');
    return serialize(credential, registering);
  } catch (error) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') {
      throw new Error(registering ? 'Se canceló la activación de la llave. Puedes intentarlo de nuevo.'
        : 'La llave no se pudo usar. Puedes intentarlo de nuevo o entrar con tu código por correo.');
    }
    if (error.name === 'InvalidStateError' && registering) throw new Error('Este dispositivo ya tiene una llave para esta cuenta.');
    if (error.name === 'SecurityError') throw new Error('Verifica el dominio y el origen permitido para las llaves en Supabase.');
    throw error;
  }
}
