import { DataProvider } from "@/contexts/DataContext";
import { UnitProvider } from "@/contexts/UnitContext";
import { SelectionsProvider } from "@/contexts/SelectionsContext";
import { WikiProvider } from "@/contexts/WikiContext";

import { CalculatorDataProvider } from "@/contexts/CalculatorDataContext";
import { LPPlanProvider } from "@/contexts/LPPlanContext";

import "./app.scss";

function App(props) {
  return (
    <DataProvider>
      <UnitProvider>
        <WikiProvider>
          <SelectionsProvider>
            <CalculatorDataProvider>
              <LPPlanProvider>{props.children}</LPPlanProvider>
            </CalculatorDataProvider>
          </SelectionsProvider>
        </WikiProvider>
      </UnitProvider>
    </DataProvider>
  );
}

export default App;
