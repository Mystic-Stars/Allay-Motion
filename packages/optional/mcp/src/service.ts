import type { LocalServiceModule } from '@allay/host-api';
import { listen } from './listener';

export const activate: LocalServiceModule['activate'] = async (host) => {
  const server = await listen(host);
  return {
    environment: () => ({ LOCAL_MCP_PORT: String(server.ticket.port), LOCAL_MCP_TOKEN: server.ticket.token }),
    disconnect: server.disconnect,
    dispose: server.dispose,
  };
};
