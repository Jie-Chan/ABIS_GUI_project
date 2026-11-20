// Element Plus 2.14.5 的双月范围面板在两次日期点击之间锁住时间栏。
// 保留面板原有渲染，只在选日期期间暂存时间，结束日期选定后再合并。
export function elementPlusDateRangeTimeFix() {
  return {
    name: 'abis:element-plus-date-range-time-input',
    transform: {
      filter: { id: /\/element-plus\/es\/components\/date-picker-panel\/src\/date-picker-com\/panel-date-range\.vue_vue_type_script_setup_true_lang\.mjs$/ },
      handler(code) {
        const replace = (before, after) => {
          if (!code.includes(before)) this.error('Element Plus 日期范围面板已变化，请检查时间输入修复')
          code = code.replace(before, after)
        }

        replace('const timeUserInput = ref({', `const pendingTimes = ref({});
          const timeDuringSelection = (type, fallback) => {
            if (rangeState.value.selecting) return pendingTimes.value[type] || minDate.value || fallback;
            return fallback;
          };
          const withTime = (date, time) => {
            if (!time) return date;
            return date.hour(time.hour()).minute(time.minute()).second(time.second());
          };
          const timeUserInput = ref({`)

        replace('const minDate_ = formatEmit(min_, 0);\n\t\t\tconst maxDate_ = formatEmit(max_, 1);', `let minDate_ = formatEmit(min_, 0);
          let maxDate_ = formatEmit(max_, 1);
          if (rangeState.value.selecting && maxDate_) {
            const { min, max } = pendingTimes.value;
            minDate_ = withTime(minDate_, min);
            maxDate_ = withTime(maxDate_, max);
            if (maxDate_.isBefore(minDate_)) {
              if (!max) maxDate_ = minDate_;
              else if (!min) minDate_ = maxDate_;
            }
          }
          pendingTimes.value = {};`)

        replace('const parsedValueD = dayjs(value, timeFormat.value).locale(lang.value);', `const parsedValueD = dayjs(value, timeFormat.value).locale(lang.value);
          if (rangeState.value.selecting) {
            if (parsedValueD.isValid()) pendingTimes.value[type] = parsedValueD;
            return;
          }`)
        replace('timeUserInput.value[type] = null;', `timeUserInput.value[type] = null;
          if (rangeState.value.selecting) {
            const timePicker = type === "min" ? minTimePickerVisible : maxTimePickerVisible;
            timePicker.value = false;
            return;
          }`)

        for (const [type, caption, visibleTime, spinnerValue] of [
          ['min', 'start', 'minDate.value', 'unref(minDate) || leftDate.value'],
          ['max', 'end', '(maxDate.value || minDate.value)', 'unref(maxDate) || rightDate.value'],
        ]) {
          const placeholder = `placeholder: unref(t)("el.datepicker.${caption}Time"),`
          replace(
            `disabled: unref(rangeState).selecting || unref(dateRangeDisabled),\n\t\t\t\t\t\t\t${placeholder}`,
            `disabled: unref(dateRangeDisabled),\n\t\t\t\t\t\t\t${placeholder}`
          )
          replace(`return ${visibleTime}.format(timeFormat.value);`, `return timeDuringSelection("${type}", ${visibleTime}).format(timeFormat.value);`)
          replace(`"parsed-value": ${spinnerValue},`, `"parsed-value": timeDuringSelection("${type}", ${spinnerValue}),`)
          replace(`if (timeUserInput.value.${type}) return;`, `if (timeUserInput.value.${type}) return;
            if (rangeState.value.selecting) {
              if (value) pendingTimes.value.${type} = value;
              if (!first) ${type}TimePickerVisible.value = visible;
              return;
            }`)
        }
        return { code, map: null }
      },
    },
  }
}
