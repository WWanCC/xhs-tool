import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createLogger } from "../logger/index.js";

const logger = createLogger("prompts");

/** 终端交互模块：每次提问结束后在 finally 释放 readline。 */
// 获取用户输入
export async function askQuestion(
  message: string
): Promise<string> {

  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    return await rl.question(message);

  } finally {
    rl.close();
  }
}

// 获取非空搜索关键词
export async function askKeyword(): Promise<string> {

  while (true) {

    const keyword = (
      await askQuestion("\n请输入搜索关键词：")
    ).trim();

    if (keyword) {
      return keyword;
    }

    logger.warn(
      "搜索关键词不能为空，请重新输入"
    );
  }
}

// 获取本次计划处理数量
export async function askPositiveInteger(
  message: string
): Promise<number> {

  while (true) {

    const rawValue = (
      await askQuestion(message)
    ).trim();

    const value = Number(rawValue);

    if (
      Number.isSafeInteger(value) &&
      value > 0
    ) {
      return value;
    }

    logger.warn(
      "请输入大于 0 的安全整数"
    );
  }
}
