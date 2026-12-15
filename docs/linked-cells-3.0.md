# 用 Excel 核对演示稿文字 · Review slide text against a workbook

1. 在项目文件中打开 PPTX，进入「意图锁」，选择一页的可编辑文本框。先保存并关闭正在编辑的表格。
2. 展开「从表格填入」，选择项目中的 XLSX，输入地址（如 B2），点「读取单元格」。文字一致可直接关联。文字不同先看差异，确认后另存并读回副本。此操作替换整个文本框。
3. 再次打开关联的演示稿或已核验副本，在「表格来源」中点「核对数据」。这里显示已明确建立的页、对象和地址关系。其他页不根据同名、同值或相似内容自动匹配。
4. 确认前表格或演示稿有过保存或替换，请刷新并重新核对。副本会继承未变对象的关联，手动改掉某个文本框会解除副本中对应的关联。也可逐项解除，原始文件保持不变。

这个版本支持本项目内不超过 16 MB 的标准单工作表文件、单个普通文本或数字单元格，按地址定位。插入行列后须自行确认地址是否仍代表同一项。数字使用原值，日期、百分比和前导零等显示格式不会自动套用。公式和旧缓存均须核实，隐藏行列、外链或复杂布局可能无法操作。每个演示稿最多关联 24 项、4 个工作簿，每个对话最多 96 项，超过时可解除不再需要的关联。

映射保存在本地，含相对路径、页号、对象标识、地址和摘要校验值。普通预览不扫描项目。点击核对时在本机解析文件。预览和另存操作会读取相关文字，目标文件中自然会包含已确认的值。表格关联的修改仅在电脑核对。生产版本及平台可用性以发布说明为准。

## English

Open a PPTX in your project, enter Intent Lock and select one editable text box. Choose a local XLSX under **Use a cell value**, enter an address and read it. Link matching text directly or review a replacement before saving a verified copy. Under **Linked cells** select **Check data** to see which mapped slide objects need review. Recheck after any change to the workbook or deck. The original stays intact.

Only explicit address links are tracked. Review addresses after inserting rows or columns. Use simple, single-sheet files and plain text or numbers. A raw number can differ from its formatted date or percentage. The whole text box is replaced. Formula caches are not treated as fresh values. Mappings are local to this conversation and project. This review is desktop-only.
