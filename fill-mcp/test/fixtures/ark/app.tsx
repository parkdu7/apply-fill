// 그리팅(greetinghr) 지원서의 날짜 칸을 흉내 낸 테스트 페이지. 실제 사이트와 같은 Ark UI(Zag.js) DatePicker.
// 칸 자리에는 버튼(aria-label "Open calendar", 글자는 값 또는 "날짜 선택")만 있고, 입력 칸은 달력 팝업 안에 있다.
import { DatePicker, parseDate, type DateValue } from '@ark-ui/react/date-picker';
import { Portal } from '@ark-ui/react/portal';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

type Level = 'day' | 'month';

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (level: Level) => (d: DateValue) => (level === 'day' ? `${d.year}. ${pad(d.month)}. ${pad(d.day)}` : `${d.year}. ${pad(d.month)}`);

const state: Record<string, string> = {};
(window as unknown as { __fixtureState: Record<string, string> }).__fixtureState = state;

interface PickerProps {
  name: string;
  level?: Level;
  /** 달력 머리글의 보기 전환 버튼(일 → 월 → 연)을 그릴지. 그리팅은 없다 */
  viewTrigger?: boolean;
  /** 칸 자리에 입력 칸을 같이 두는 Ark 기본 구성 */
  inputInControl?: boolean;
  disabled?: boolean;
  max?: DateValue;
  /** 팝업 안 입력 칸에 써도 달력이 따라오지 않는 사이트 (넘김 버튼으로만 옮길 수 있다) */
  deadInput?: boolean;
  /** 비어 있을 때 버튼에 보이는 글자. 그리팅은 라벨 없이 "입학일"처럼 칸 이름을 여기에 쓰기도 한다 */
  emptyText?: string;
}

function Picker({ name, level = 'day', viewTrigger = false, inputInControl = false, disabled, max, deadInput, emptyText = '날짜 선택' }: PickerProps) {
  const [value, setValue] = useState<DateValue[]>([]);
  const format = fmt(level);
  const header = (text: string) =>
    viewTrigger ? (
      <DatePicker.ViewTrigger>
        <DatePicker.RangeText />
      </DatePicker.ViewTrigger>
    ) : (
      <span>{text}</span>
    );
  return (
    <DatePicker.Root
      locale="ko-KR"
      value={value}
      disabled={disabled}
      max={max}
      format={format}
      minView={level}
      defaultView={level}
      placeholder={level === 'day' ? '2026. 12. 05' : '2026. 12'}
      onValueChange={(e) => {
        setValue(e.value);
        state[name] = e.value[0] ? format(e.value[0]) : '';
      }}
    >
      <DatePicker.Control>
        {inputInControl && <DatePicker.Input />}
        <DatePicker.Trigger>
          {inputInControl ? null : <span>{value[0] ? format(value[0]) : emptyText}</span>}
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <rect x="1" y="2" width="12" height="11" fill="none" stroke="currentColor" />
          </svg>
        </DatePicker.Trigger>
      </DatePicker.Control>
      <Portal>
        <DatePicker.Positioner>
          <DatePicker.Content>
            {deadInput ? (
              <input data-scope="date-picker" data-part="input" placeholder="2026. 12. 05" defaultValue="" />
            ) : (
              !inputInControl && <DatePicker.Input />
            )}
            <DatePicker.View view="day">
              <DatePicker.Context>
                {(api) => (
                  <>
                    <DatePicker.ViewControl>
                      <DatePicker.PrevTrigger>‹</DatePicker.PrevTrigger>
                      {header(api.visibleRangeText.start)}
                      <DatePicker.NextTrigger>›</DatePicker.NextTrigger>
                    </DatePicker.ViewControl>
                    <DatePicker.Table>
                      <DatePicker.TableHead>
                        <DatePicker.TableRow>
                          {api.weekDays.map((d, i) => (
                            <DatePicker.TableHeader key={i}>{d.narrow}</DatePicker.TableHeader>
                          ))}
                        </DatePicker.TableRow>
                      </DatePicker.TableHead>
                      <DatePicker.TableBody>
                        {api.weeks.map((week, i) => (
                          <DatePicker.TableRow key={i}>
                            {week.map((day, j) => (
                              <DatePicker.TableCell key={j} value={day}>
                                <DatePicker.TableCellTrigger>{day.day}</DatePicker.TableCellTrigger>
                              </DatePicker.TableCell>
                            ))}
                          </DatePicker.TableRow>
                        ))}
                      </DatePicker.TableBody>
                    </DatePicker.Table>
                  </>
                )}
              </DatePicker.Context>
            </DatePicker.View>
            <DatePicker.View view="month">
              <DatePicker.Context>
                {(api) => (
                  <>
                    <DatePicker.ViewControl>
                      <DatePicker.PrevTrigger>‹</DatePicker.PrevTrigger>
                      {header(String(api.visibleRange.start.year))}
                      <DatePicker.NextTrigger>›</DatePicker.NextTrigger>
                    </DatePicker.ViewControl>
                    <DatePicker.Table>
                      <DatePicker.TableBody>
                        {api.getMonthsGrid({ columns: 4, format: 'short' }).map((months, i) => (
                          <DatePicker.TableRow key={i}>
                            {months.map((m, j) => (
                              <DatePicker.TableCell key={j} value={m.value}>
                                <DatePicker.TableCellTrigger>{m.label}</DatePicker.TableCellTrigger>
                              </DatePicker.TableCell>
                            ))}
                          </DatePicker.TableRow>
                        ))}
                      </DatePicker.TableBody>
                    </DatePicker.Table>
                  </>
                )}
              </DatePicker.Context>
            </DatePicker.View>
            <DatePicker.View view="year">
              <DatePicker.Context>
                {(api) => (
                  <>
                    <DatePicker.ViewControl>
                      <DatePicker.PrevTrigger>‹</DatePicker.PrevTrigger>
                      {header('')}
                      <DatePicker.NextTrigger>›</DatePicker.NextTrigger>
                    </DatePicker.ViewControl>
                    <DatePicker.Table>
                      <DatePicker.TableBody>
                        {api.getYearsGrid({ columns: 4 }).map((years, i) => (
                          <DatePicker.TableRow key={i}>
                            {years.map((y, j) => (
                              <DatePicker.TableCell key={j} value={y.value}>
                                <DatePicker.TableCellTrigger>{y.label}</DatePicker.TableCellTrigger>
                              </DatePicker.TableCell>
                            ))}
                          </DatePicker.TableRow>
                        ))}
                      </DatePicker.TableBody>
                    </DatePicker.Table>
                  </>
                )}
              </DatePicker.Context>
            </DatePicker.View>
          </DatePicker.Content>
        </DatePicker.Positioner>
      </Portal>
    </DatePicker.Root>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="item">
      <div className="label">{label}</div>
      {children}
    </div>
  );
}

function App() {
  const [name, setName] = useState('');
  return (
    <main>
      <h1>테스트금융 지원서</h1>
      <section>
        <h2>경력</h2>
        <div className="row">
          <Item label="회사명 *">
            <input placeholder="회사명을 입력해주세요." value={name} onChange={(e) => { setName(e.target.value); state.company = e.target.value; }} />
          </Item>
          <Item label="입사일 *">
            <Picker name="joined" level="month" />
          </Item>
          <Item label="퇴사일">
            <Picker name="left" level="month" viewTrigger />
          </Item>
        </div>
      </section>
      <section>
        <h2>학력</h2>
        <div className="row">
          <div className="item">
            <Picker name="entered" level="month" emptyText="입학일" />
          </div>
          <div className="item">
            <Picker name="graduated" level="month" emptyText="졸업일" />
          </div>
        </div>
      </section>
      <section>
        <h2>자격증</h2>
        <div className="row">
          <Item label="취득일 *">
            <Picker name="acquired" />
          </Item>
          <Item label="갱신일">
            <Picker name="renewed" viewTrigger />
          </Item>
          <Item label="만료일">
            <Picker name="expires" disabled />
          </Item>
          <Item label="발급일">
            <Picker name="issued" deadInput />
          </Item>
        </div>
      </section>
      <section>
        <h2>어학</h2>
        <div className="row">
          <Item label="응시일">
            <Picker name="tested" inputInControl />
          </Item>
          <Item label="발표일">
            <Picker name="announced" max={parseDate('2026-06-30')} />
          </Item>
        </div>
      </section>
      <button type="button">임시저장</button>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
