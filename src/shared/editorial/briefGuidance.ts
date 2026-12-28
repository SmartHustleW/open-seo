import { queryAttribute } from "./queryAttributes";

// These are editorial prompts. The source queries supply the subject, never
// the evidence for an answer.
export function briefGuidance(keyword: string, entity: string, zh: boolean) {
  const kind = queryAttribute(keyword)?.[0] ?? "Overview";
  const t = (en: string, cn: string) => (zh ? cn : en);
  switch (kind) {
    case "Pricing":
      return {
        subheading: t("A worked cost breakdown", "总成本计算示例"),
        heading: t("Cost and conditions", "费用与适用条件"),
        detail: t(
          "Show the full cost for one example, separating fixed fees from variable charges.",
          "用一个算例展示总成本，分开列出固定费用和按比例收取的费用。",
        ),
        proof: t(
          "Recalculate a dated example from the provider’s published terms. Include exclusions and rounding.",
          "按注明日期的官方条款复算一次，写明例外和取整规则。",
        ),
        faq: t(
          "Which charges can change the final cost?",
          "哪些费用会改变最终成本？",
        ),
      };
    case "Comparison":
      return {
        subheading: t(
          "Which option fits which constraints?",
          "怎样根据限制条件选择方案？",
        ),
        heading: t("How the options compare", "不同选择的适用场景"),
        detail: t(
          "Match each option to a reader’s constraints and explain one trade-off.",
          "按用户限制条件比较方案，说明各自需要做出的取舍。",
        ),
        proof: t(
          "Test two options with the same inputs. Publish the date, criteria, results and a case where the recommendation changes.",
          "用相同输入实测两个方案。记录日期、评估标准和结果，补充一个会改变选择的反例。",
        ),
        faq: t(
          "When would a different option be a better fit?",
          "什么情况下更适合选择另一种方案？",
        ),
      };
    case "Instructions":
      return {
        subheading: t(
          "From sample input to expected result",
          "从输入到结果的完整示例",
        ),
        heading: t("Step-by-step walkthrough", "分步操作"),
        detail: t(
          "List prerequisites, show one input and walk through the expected result.",
          "列出前置条件，用一组真实输入逐步演示并说明预期结果。",
        ),
        proof: t(
          "Repeat the process from a clean start and record one failure and its fix.",
          "从初始状态复现实操，记录一次失败和解决方法。",
        ),
        faq: t(
          "What should I check if the result looks wrong?",
          "结果与预期不符时，应该先检查什么？",
        ),
      };
    case "Download":
      return {
        subheading: t(
          "Publisher and device compatibility",
          "发布方与设备兼容性",
        ),
        heading: t("Official download and setup", "官方下载与安装"),
        detail: t(
          "Identify the publisher, supported devices and the first screen after installation.",
          "确认发布方、支持的设备和安装后的首个界面。",
        ),
        proof: t(
          "Verify the official listing and record the version and device tested.",
          "核对官方发布页，记录实测版本和设备。",
        ),
        faq: t(
          "How can I verify that the download is official?",
          "怎样确认下载的是官方版本？",
        ),
      };
    case "Purchase":
      return {
        subheading: t(
          "The final price and cancellation terms",
          "结算价格和取消规则",
        ),
        heading: t("Before placing an order", "下单前的核对项"),
        detail: t(
          "Explain eligibility, delivery, cancellation and the total at checkout.",
          "说明购买条件、交付方式、取消规则和结算总额。",
        ),
        proof: t(
          "Check the current order flow against the published terms and document any exceptions.",
          "对照公开条款核查下单流程，记录例外。",
        ),
        faq: t(
          "What can I change after ordering?",
          "下单后还可以修改哪些信息？",
        ),
      };
    case "Account access":
      return {
        subheading: t("How to restore access", "如何恢复账号访问"),
        heading: t("Sign-in and recovery", "登录与账号恢复"),
        detail: t(
          "Point to the official sign-in page and explain the recovery route.",
          "给出官方登录入口，说明账号恢复步骤。",
        ),
        proof: t(
          "Verify the recovery instructions in official support documentation. Omit personal information.",
          "通过官方帮助文档核实恢复流程，隐去个人信息。",
        ),
        faq: t(
          "Where can I get help if I cannot sign in?",
          "无法登录时应从哪里获得帮助？",
        ),
      };
    case "Definition":
      return {
        subheading: t(
          "Similar terms and key differences",
          "相近概念与关键区别",
        ),
        heading: t("Definition and scope", "定义与边界"),
        detail: t(
          "Define the term in one sentence and distinguish it from the closest alternative.",
          "用一句话定义概念，并说明与相近概念的区别。",
        ),
        proof: t(
          "Give one documented example and a counterexample that tests the definition.",
          "给出一个有出处的实例和一个用于检验定义的反例。",
        ),
        faq: t(
          "What falls outside this definition?",
          "哪些情况不属于这个概念？",
        ),
      };
    case "Overview":
      return {
        subheading: t("What you need to get started", "开始前要准备什么"),
        heading: t("When it applies", "适用场景"),
        detail: t(
          "Identify the reader’s goal, the inputs they need and a useful next step.",
          "说明读者目标、所需信息和可执行的下一步。",
        ),
        proof: t(
          "Document one real use case with the starting conditions, result and limitations.",
          "记录一个实际案例，写明初始条件、结果和限制。",
        ),
        faq: t(
          "When is " + entity + " useful?",
          "哪些场景适合「" + entity + "」？",
        ),
      };
  }
}
