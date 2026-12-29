// Minimal Cognito client using the public User Pools API (no SDK needed in the browser).
import { config } from "./config";

const call = async (target: string, body: object) => {
  const res = await fetch(`https://cognito-idp.${config.region}.amazonaws.com/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": `AWSCognitoIdentityProviderService.${target}` },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? data.__type ?? "Auth error");
  return data;
};

export const signUp = (email: string, password: string) =>
  call("SignUp", { ClientId: config.clientId, Username: email, Password: password, UserAttributes: [{ Name: "email", Value: email }] });

export const confirmSignUp = (email: string, code: string) =>
  call("ConfirmSignUp", { ClientId: config.clientId, Username: email, ConfirmationCode: code });

export const signIn = async (email: string, password: string): Promise<string> => {
  const r = await call("InitiateAuth", { ClientId: config.clientId, AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: { USERNAME: email, PASSWORD: password } });
  return r.AuthenticationResult.IdToken as string;
};
