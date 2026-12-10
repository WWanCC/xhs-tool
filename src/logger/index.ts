
import pino from 'pino';
import { resolve } from 'node:path';

// 1. 获取日志文件的绝对路径
const logFilePath = resolve(
  process.cwd(),
  'logs',
  'app.log'
);

// 2. 配置日志输出目标
const transport = pino.transport({
  targets: [
    {
      // 输出到控制台，并美化格式
      target: 'pino-pretty',
      level: 'debug',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      },
    },
    {
      // 输出到文件，保留原始 JSON
      target: 'pino/file',
      level: 'debug',
      options: {
        destination: logFilePath,
        mkdir: true,
      },
    },
  ],
});

// 3. 创建根 Logger
const rootLogger = pino(
  {
    level: 'debug',
    timestamp: pino.stdTimeFunctions.isoTime,
    base: {
      app: 'xhs-automation',
    },
  },
  transport
);

// 4. 创建带模块名称的 Logger
export function createLogger(moduleName: string) {
  return rootLogger.child({
    module: moduleName,
  });
}
