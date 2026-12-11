
import { createInterface, type Interface } from "node:readline";
import { stdin, stdout } from "node:process";

type TaskState = "running" | "paused" | "stopping";

export class TaskController {
  private state: TaskState = "running";

  private readline: Interface | null = null;

  private resumeResolver: (() => void) | null = null;

  private isClosing = false;

  // 开始监听终端
  start(): void {
    if (this.readline) {
      throw new Error("任务控制器已经启动");
    }

    this.readline = createInterface({
      input: stdin,
      output: stdout,
    });

    this.readline.on("line", this.handleLine);
    this.readline.on("SIGINT", this.handleSigint);
    this.readline.on("close", this.handleClose);

    stdout.write(
      "\n========== 任务控制 ==========\n" +
      "p + Enter：暂停任务\n" +
      "r + Enter：恢复任务\n" +
      "q + Enter：停止并保存\n" +
      "help + Enter：查看命令\n" +
      "==============================\n\n"
    );
  }

  // 处理终端输入
  private handleLine = (rawLine: string): void => {
    const command = rawLine.trim().toLowerCase();

    if (!command) {
      return;
    }

    switch (command) {
      case "p":
      case "pause":
        this.pause();
        break;

      case "r":
      case "resume":
        this.resume();
        break;

      case "q":
      case "quit":
      case "stop":
        this.requestStop();
        break;

      case "help":
        stdout.write(
          "\np：暂停\n" +
          "r：恢复\n" +
          "q：停止并保存\n\n"
        );
        break;

      default:
        stdout.write(
          `未知命令：${command}，输入 help 查看帮助。\n`
        );
    }
  };

  // 处理 Ctrl+C
  private handleSigint = (): void => {
    this.requestStop();
  };

  // 处理终端输入流关闭
  private handleClose = (): void => {
    if (this.isClosing) {
      return;
    }

    this.requestStop();
  };

  // 请求暂停
  private pause(): void {
    if (this.state === "stopping") {
      stdout.write("\n任务正在停止，不能暂停。\n");
      return;
    }

    if (this.state === "paused") {
      stdout.write("\n任务已经处于暂停状态。\n");
      return;
    }

    this.state = "paused";

    stdout.write(
      "\n已收到暂停请求。\n" +
      "当前笔记处理完成并保存后，将进入暂停状态。\n"
    );
  }

  // 恢复任务
  private resume(): void {
    if (this.state === "stopping") {
      stdout.write("\n任务正在停止，不能恢复。\n");
      return;
    }

    if (this.state !== "paused") {
      stdout.write("\n任务当前没有暂停。\n");
      return;
    }

    this.state = "running";

    this.resolvePauseWaiter();

    stdout.write("\n任务已恢复，继续执行。\n");
  }

  // 请求停止
  private requestStop(): void {
    if (this.state === "stopping") {
      return;
    }

    this.state = "stopping";

    // 如果当前处于暂停状态，唤醒等待中的任务
    this.resolvePauseWaiter();

    stdout.write(
      "\n已收到停止请求。\n" +
      "将在当前安全检查点退出。\n"
    );
  }

  // 等待恢复或检查是否应该停止
  async checkpoint(): Promise<boolean> {
    while (this.state === "paused") {
      await new Promise<void>((resolve) => {
        this.resumeResolver = resolve;
      });
    }

    return this.state !== "stopping";
  }

  // 唤醒暂停中的任务
  private resolvePauseWaiter(): void {
    const resolve = this.resumeResolver;

    this.resumeResolver = null;

    resolve?.();
  }

  // 关闭终端监听
  close(): void {
    this.isClosing = true;

    this.state = "stopping";

    this.resolvePauseWaiter();

    const readline = this.readline;

    this.readline = null;

    if (!readline) {
      return;
    }

    readline.off("line", this.handleLine);
    readline.off("SIGINT", this.handleSigint);
    readline.off("close", this.handleClose);

    readline.close();
  }
}
