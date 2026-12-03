# AI 评论提示词批量评估

将真实评论填写到同目录的 `input.csv`，每行一条。CSV 支持带引号的逗号、双引号和多行评论，可以用表格软件编辑。

| 列名 | 内容 |
|---|---|
| `id` | 样本编号，可留空自动编号 |
| `nickname` | 评论者昵称，可留空 |
| `level` | 可选 B 站账号等级，支持 `0`~`6` 或 `LV0`~`LV6`，留空表示未知 |
| `comment` | 完整评论原文，必填 |
| `label` | 可选人工标签，`ai` 表示已知 AI 评论，`human` 表示已知真人评论，`uncertain` 表示暂不确定；也可留空 |

候选提示词保存在 `prompt.txt`。它会综合正文中的“鱼八股”特征、账号等级（2~3 级偏低等级与大于 3 级区别对待）与昵称线索，并要求引用正文证据。可以直接编辑提示词文件后重新评估。

## 执行

在项目根目录执行，模型地址、名称和密钥从 `MINIMAX_BASE_URL`、`MINIMAX_MODEL`、`MINIMAX_API_KEY` 环境变量读取。

支持以 `/anthropic` 结尾的 Anthropic 兼容地址和以 `/v1` 结尾的 OpenAI 兼容地址，脚本按实际地址选择对应调用方式。

```bash
npm run eval:ai-comments -- --input scripts/ai-comment-eval/input.csv --output temp/ai-comment-eval/run-01
```

先检查输入格式。

```bash
npm run eval:ai-comments -- --input scripts/ai-comment-eval/input.csv --check-input
```

先评估前五条真实评论。

```bash
npm run eval:ai-comments -- --input scripts/ai-comment-eval/input.csv --output temp/ai-comment-eval/first-5 --limit 5
```

环境变量保存在文件时，可加 `--env-file /绝对路径/模型配置.env`。该文件中的变量用于填充当前进程尚未设置的环境变量。指定其他提示词时可加 `--prompt /绝对路径/提示词.txt`。指定自适应思考强度时可加 `--effort low`（支持 `low` / `medium` / `high`）。

自定义提示词只需返回 `{"verdict":"strongly_suspected"}` 或 `{"verdict":"uncertain"}`。模型回复不符合格式时，脚本保存原始回复并立即停止。

省略 `--output` 时，会在 `temp/ai-comment-eval/` 下创建按本轮开始时间命名的结果目录。显式指定已存在的结果目录时会覆盖该目录中的本轮结果文件。每条评论依次调用一次模型，失败时立即停止，已完成的结果保留。

## 输出

| 文件 | 内容 |
|---|---|
| `results.csv` | 可直接用表格软件查看的昵称、账号等级、评论、人工标签、模型判定、是否通过共享条件、耗时与 token 用量 |
| `results.jsonl` | 每行一条完整记录，包含模型原始回复和 token（文本计量单位）用量 |
| `summary.json` | 本轮模型与文件信息、完成状态、样本数、Token 汇总和人工标签对照指标 |
| `prompt.txt` | 本轮实际使用的提示词副本 |

“通过共享条件”对应模型判定 `verdict === 'strongly_suspected'`。人工标签为 `ai` 或 `human` 的已完成样本参与指标计算，未标注和 `uncertain` 样本仅展示结果。没有可计算的分母时，指标为 `null`。

| 指标 | 含义 |
|---|---|
| `accuracy` | 准确率，判定与人工标签一致的比例 |
| `precision` | 放行准确率，通过共享条件的样本中，人工标注为 AI 的比例 |
| `recall` | 检出率，人工标注为 AI 的样本中通过共享条件的比例 |
| `falsePositiveRate` | 误伤率，人工标注为真人的样本中通过共享条件的比例 |
| `falseNegativeRate` | 漏检率，人工标注为 AI 的样本中未通过共享条件的比例 |

本脚本直接调用 MiniMax，并把评估结果保存到指定目录。候选提示词的评估结果供人工检查，线上评论复核通过其服务端提示词执行。
