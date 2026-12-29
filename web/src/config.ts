export const config = {
  region: import.meta.env.VITE_REGION as string,
  apiUrl: import.meta.env.VITE_API_URL as string,
  wsUrl: import.meta.env.VITE_WS_URL as string,
  clientId: import.meta.env.VITE_USER_POOL_CLIENT_ID as string,
};
