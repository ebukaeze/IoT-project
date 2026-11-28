import "./App.css";
import FetchData from "./components/FetchData";
import Navbar from "./components/Navbar";

function App() {
  return (
    <>
      <section className="container">
        <Navbar />
        <div className="dashboard-container">
          <FetchData />
        </div>
      </section>
    </>
  );
}

export default App;
