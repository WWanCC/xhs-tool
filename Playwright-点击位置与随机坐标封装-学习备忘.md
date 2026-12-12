# Playwright 点击位置与随机坐标封装：学习备忘

> 整理日期：2026-12-12\
> 用途：先保存本次讨论的设计思路，后续学习时再逐步实现。本文是学习笔记，不代表已经集成到项目中。

## 一、核心结论

Playwright 的点击操作可以让网页观察到点击事件及其位置。对于常规的：

``` ts
await locator.click();
```

Playwright
通常会在元素可点击区域内选择一个点击点，默认行为通常表现为点击元素中心附近。

如果希望控制点击位置，可以使用：

``` ts
await locator.click({
  position: {
    x: 30,
    y: 15
  }
});
```

这里的 `position` 是**相对于目标元素的局部坐标**，不是浏览器视口坐标。

需要区分：

-   `locator.click()`：对定位到的元素执行点击，Playwright
    会进行可操作性检查并等待。
-   `locator.click({ position })`：在元素内部指定相对位置点击。
-   `page.mouse.click(x, y)`：使用浏览器视口坐标执行鼠标点击。
-   `locator.dispatchEvent('click')` 或
    `element.click()`：通过脚本派发/调用点击，不等同于真实鼠标输入过程。

随机化点击位置只改变点击坐标这一项特征，不能据此认定自动化行为不会被识别，也不应为了随机而牺牲点击可靠性。

## 二、网页能观察到哪些点击信息？

网页可以通过事件监听器读取点击事件中的信息，例如：

``` ts
document.addEventListener('click', (event) => {
  console.log({
    clientX: event.clientX,
    clientY: event.clientY,
    screenX: event.screenX,
    screenY: event.screenY,
    target: event.target,
    isTrusted: event.isTrusted
  });
});
```

常见属性：

  属性                    含义
  ----------------------- ------------------------------
  `clientX` / `clientY`   点击点相对于浏览器视口的坐标
  `screenX` / `screenY`   点击点相对于屏幕的坐标
  `target`                触发事件的目标节点
  `isTrusted`             事件是否由浏览器用户代理生成

`isTrusted` 不是"是否使用
Playwright"的专用标记。它主要用于区分浏览器生成的事件与脚本派发的事件。不能只凭某一个属性判断自动化工具。

## 三、为什么随机点击位置需要受元素尺寸约束？

假设按钮只有 `10px × 10px`，如果随机函数生成：

``` ts
{
  x: 100,
  y: 100
}
```

这个点已经超出元素范围。它可能导致：

-   点击点不在目标元素上；
-   Playwright 的点击可操作性检查无法通过；
-   点击等待超时并抛出错误；
-   如果强制绕过检查，可能误点页面上的其他位置。

因此，随机坐标必须根据目标元素的尺寸计算，并且要考虑元素实际可点击区域。

## 四、建议的函数组合设计

本次讨论形成的设计是：把"获取元素边界""计算局部坐标""执行点击"拆开，再按需要组合。

``` text
业务代码
   |
   v
clickElement(locator, options)
   |
   +---- 默认模式：locator.click()
   |
   +---- 特殊模式：
            |
            v
       获取元素边界
       locator.boundingBox()
            |
            v
       计算随机局部坐标
       getRandomPosition(box)
            |
            v
       locator.click({ position })
```

建议保留普通点击作为默认方式；随机位置点击作为可选能力，而不是强制替换所有点击。

## 五、获取元素边界：boundingBox()

Playwright 提供：

``` ts
const box = await locator.boundingBox();
```

返回值通常包含：

``` ts
{
  x: 100,
  y: 200,
  width: 80,
  height: 40
}
```

字段含义：

  字段       含义
  ---------- ---------------------------
  `x`        元素边界在视口中的 X 坐标
  `y`        元素边界在视口中的 Y 坐标
  `width`    元素边界宽度
  `height`   元素边界高度

注意：

1.  元素不可见或无法取得边界时，`boundingBox()` 可能返回
    `null`，代码必须处理这种情况。
2.  `box.x` 和 `box.y` 是视口坐标；`locator.click({ position })`
    要的是元素内部的相对坐标。
3.  因此，计算 `locator.click({ position })` 的局部位置时，主要使用
    `width` 和 `height`，不能直接把 `box.x`、`box.y` 当作
    `position.x`、`position.y`。
4.  Playwright 对 `position` 的定义是相对于元素的 padding
    box。后续实现时，需要留意边框、内边距和元素实际可点击区域之间的差异，不能仅凭外层边界尺寸就假设每个点都有效。

## 六、随机坐标函数的初步设计

可以让随机函数接收一个对象，只依赖它需要的尺寸属性：

``` ts
type ElementSize = {
  width: number;
  height: number;
};

type ClickPosition = {
  x: number;
  y: number;
};

function getRandomPosition(
  box: ElementSize
): ClickPosition {
  return {
    x: Math.random() * box.width,
    y: Math.random() * box.height
  };
}
```

这段代码用于理解"把尺寸对象传给函数"的思路。它还不是完整的生产实现：

-   需要考虑边界余量，避免坐标落在边缘；
-   需要处理过小或无效尺寸；
-   需要确认坐标范围与 `locator.click({ position })` 的 padding box
    坐标约定一致；
-   需要处理元素布局变化、遮挡或点击前元素移动等情况。

## 七、初步封装示意

把获取边界、计算坐标和执行点击组合起来：

``` ts
async function clickRandom(locator) {
  const box = await locator.boundingBox();

  if (!box) {
    throw new Error('无法获取元素边界');
  }

  const position = getRandomPosition(box);

  await locator.click({ position });
}
```

这只是教学示意，尚未处理 TypeScript
完整类型、边界保护、极小元素、布局变化及异常策略。后续学习时再逐项完善。

## 八、建议的项目接口

未来可以在公共工具模块中统一管理点击行为，例如：

``` text
src/
└── utils/
    └── mouse.ts
```

接口方向可以是：

``` ts
// 普通点击：默认方式
await clickElement(locator);

// 随机局部位置点击：显式选择
await clickElement(locator, {
  mode: 'random'
});
```

具体 API 暂不定稿，等学习完函数参数、对象类型、联合类型和 Playwright
Locator 类型后再实现。

## 九、当前建议与待学习清单

### 当前建议

  场景                             建议
  -------------------------------- ---------------------------------------
  普通按钮                         默认 `locator.click()`
  大面积且内部区域均可点击的元素   确有需要时再考虑指定位置
  很小的图标或关闭按钮             优先中心点击和可靠定位
  输入框                           优先保证元素定位、焦点和输入状态
  页面布局容易变化的元素           点击前重新定位/检查，不要依赖过期坐标

不建议为了随机而把所有点击强制改成随机坐标。随机坐标不是规避自动化检测的可靠方法。

### 后续学习清单

-   [ ] `locator.boundingBox()` 的返回类型及 `null` 处理
-   [ ] 视口坐标与元素局部坐标的区别
-   [ ] `locator.click({ position })` 的坐标参考系
-   [ ] TypeScript 对象类型与参数类型约束
-   [ ] `ElementSize`、`ClickPosition` 等类型定义
-   [ ] 随机数范围、边界余量与极小尺寸处理
-   [ ] 封装 `clickElement()` 的参数设计
-   [ ] Playwright 点击的 actionability checks、自动等待与超时异常

------------------------------------------------------------------------

**记忆要点：** `boundingBox()`
负责提供元素边界信息；随机函数根据尺寸计算局部坐标；`locator.click({ position })`
负责在目标元素内部执行点击。三者可以组合封装，但普通点击应继续作为默认方案。
