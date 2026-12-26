import { readConfig } from './config';
import { startServer } from './server';
import { openLedger } from './storage';

async function main() {
  process.umask(0o077);
  const config = readConfig(process.env);
  if (process.argv.length === 3 && process.argv[2] === '--init-db') {
    (await openLedger(config, true)).close();
    console.log('已创建新台账，尚未恢复数据。');
    return;
  }
  if (process.argv.length !== 2) throw new Error('启动参数无效');
  const server = await startServer(config);
  const stop = () => {
    server.close().catch(() => {
      console.error('关闭台账失败。');
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  console.log('签发服务已启动，监听 127.0.0.1:' + config.ACTIVATION_PORT);
}

// JSON 解析错误、校验异常和密钥导入异常都可能包含原文。
main().catch(() => {
  console.error('启动失败，请检查运行参数、密钥权限、公钥、台账和监听端口。');
  process.exitCode = 1;
});
