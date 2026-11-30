import { UnitProvider } from "@/contexts/UnitContext";
import { WikiProvider } from "@/contexts/WikiContext";

import { CalculatorDataProvider } from "@/contexts/CalculatorDataContext";
import { LPPlanProvider } from "@/contexts/LPPlanContext";

import "./app.scss";

function App(props) {
  return (
    <UnitProvider>
      <WikiProvider>
        <CalculatorDataProvider>
          <LPPlanProvider>{props.children}</LPPlanProvider>
        </CalculatorDataProvider>
      </WikiProvider>
    </UnitProvider>
  );
}

export default App;
