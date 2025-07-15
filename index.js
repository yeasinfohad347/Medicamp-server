const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const app = express();
const port = process.env.PORT || 3000;

//middleware
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello World!");
});

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.8lttcwc.mongodb.net/${process.env.DB_NAME}?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)

    const db = client.db("MediCamp");
    const campsCollection = db.collection("AllCamp");

    const participantCollection = client
      .db("MediCamp")
      .collection("participants");

    const usersCollection = client.db("MediCamp").collection("users");

    //get popular camp data
    app.get("/popular-camps", async (req, res) => {
      try {
        const result = await campsCollection
          .find()
          .sort({ participantCount: -1 }) // Sort by participantCount descending
          .limit(6) // Limit to 6 camps
          .toArray();
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to load camps", error });
      }
    });

    app.get("/available-camps", async (req, res) => {
      try {
        const result = await campsCollection.find().toArray();

        res.send(result);
      } catch (error) {
        console.error("Failed to fetch available camps:", error);
        res
          .status(500)
          .send({ message: "Failed to load available camps", error });
      }
    });

    app.get("/camps/:id", async (req, res) => {
      try {
        const campId = req.params.id;
        const camp = await campsCollection.findOne({
          _id: new ObjectId(campId),
        });
        if (!camp) return res.status(404).send({ message: "Camp not found" });
        res.send(camp);
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error" });
      }
    });

    //get role
    app.get("/users/:email", async (req, res) => {
      const email = req.params.email;
      const user = await usersCollection.findOne({ email });
      res.send(user || {});
    });

    //for dashboard
    // Organizer Stats Route
    app.get("/admin-dashboard-stats", async (req, res) => {
      const totalCamps = await campsCollection.countDocuments();
      const totalParticipants = await participantCollection.countDocuments();
      const totalRevenue = await participantCollection
        .aggregate([{ $group: { _id: null, total: { $sum: "$campFees" } } }])
        .toArray();

      res.send({
        totalCamps,
        totalParticipants,
        totalRevenue: totalRevenue[0]?.total || 0,
      });
    });

    // User Stats Route
    app.get("/user-dashboard-stats", async (req, res) => {
      const email = req.query.email;
      const userCamps = await participantCollection.find({ email }).toArray();
      const totalPayments = userCamps.reduce(
        (sum, c) => sum + (c.campFees || 0),
        0
      );
      const upcomingCamp = userCamps[0]?.campName || "None";

      res.send({
        totalRegistered: userCamps.length,
        totalPayments,
        upcomingCamp,
      });
    });

    app.post("/participants", async (req, res) => {
      try {
        const participant = req.body;

        // Optionally, validate data here before inserting

        const result = await participantCollection.insertOne(participant);
        res.send({ success: true, insertedId: result.insertedId });
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to register participant" });
      }
    });

    //save user on DB

    app.put("/users/:email", async (req, res) => {
      const email = req.params.email;
      const user = req.body;

      const query = { email };

      // Check if user already exists
      const existingUser = await usersCollection.findOne(query);

      if (existingUser) {
        // Don't overwrite role if user already exists
        const updateDoc = {
          $set: {
            name: user.name,
            photoURL: user.photoURL,
            // Do NOT update role here to avoid overwriting admin
          },
        };

        const result = await usersCollection.updateOne(query, updateDoc);
        return res.send(result);
      } else {
        // New user - set default role
        const updateDoc = {
          $set: {
            name: user.name,
            photoURL: user.photoURL,
            role: user.role || "user",
          },
        };
        const options = { upsert: true };
        const result = await usersCollection.updateOne(
          query,
          updateDoc,
          options
        );
        return res.send(result);
      }
    });

    //admin profile update api
    app.put("/users/:email", async (req, res) => {
      const email = req.params.email;
      const user = req.body;

      const query = { email };
      const updateDoc = {
        $set: {
          name: user.name,
          photoURL: user.photoURL,
          contact: user.contact,
          role: user.role || "user",
        },
      };

      const options = { upsert: true };
      const result = await usersCollection.updateOne(query, updateDoc, options);
      res.send(result);
    });

    app.patch("/camps/increment/:id", async (req, res) => {
      try {
        const campId = req.params.id;

        const result = await campsCollection.updateOne(
          { _id: new ObjectId(campId) },
          { $inc: { participantCount: 1 } }
        );

        if (result.modifiedCount === 0) {
          return res
            .status(404)
            .send({ message: "Camp not found or count not updated" });
        }

        res.send({ success: true });
      } catch (error) {
        console.error(error);
        res
          .status(500)
          .send({ message: "Failed to increment participant count" });
      }
    });

    await client.connect();
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    //await client.close();
  }
}
run().catch(console.dir);

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
